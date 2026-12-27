'use strict';

// How far a simulated aircraft may taxi along its way now (docs/adr/0221): the nearest of all that makes it stand. Pure. What it was told
// comes from its strip (word.js), what is around it is given.
//   - no word to taxi, or told to hold position: no farther than it needs to stop
//   - a runway its way crosses: short of it until it may cross it (3-7-2 c)
//   - the runway it departs from: short of it until it may line up (3-9-4) or take off (3-9-10); lined up it stands at the end of its way, and
//     DCS's tower lands nobody then. Cleared for takeoff it goes on, but across no other runway without a word for that
//   - with a slot in the last chance on its way (last-chance.js) it waits there for its runway, not at the hold line; one that landed until it is
//     made safe (`word.isSafe`)
//   - other aircraft: GAP_M between it and one on its way, and short of the place where another one's way comes onto its own when that one
//     is nearer to it
// A place on the way is the aircraft's middle: `noseM` is what is ahead of it. On a runway already it goes on until it is off it.

const { alongLine, distance } = require('./geometry.js');

const GAP_M = 30;
const BESIDE_M = 14;      // farther off its way than that another is not in it
const LOOK_M = 250;
const GOES_M = 60;        // before the hold line of its runway DCS's tower is told that it goes, not sooner: from then on nobody lands
const SHORT_M = 2;
const OVER_M = 5;         // its nose so far over the hold line: it goes on, off the runway
const BRAKE_MS2 = 0.9;    // the DCS side's (tools/dcs-ground/movement.lua SLOWS)
const MS_PER_KT = 0.514444;

const stoppingM = (kt) => (kt * MS_PER_KT) ** 2 / (2 * BRAKE_MS2);
const shortOf = (hold, noseM) => hold.atM - noseM - SHORT_M;

/** The first runway ahead it may not go onto, or null. */
function heldAt(holds, { alongM, noseM }, word) {
  for (const hold of holds) {
    const isLast = hold.toM === null;
    const isBehind = !isLast && alongM > hold.toM;
    const isOnIt = alongM + noseM > hold.atM + OVER_M;
    if (isBehind || isOnIt) continue;
    if (!(isLast ? word.mayEnter : word.mayCross(hold.ends))) return hold;
  }
  return null;
}

/** Where on the way another makes it stand, or Infinity. */
function behind(points, { alongM, noseM }, other) {
  const at = (p) => alongLine(points, p, Math.max(0, alongM - noseM));
  const isAhead = ({ atM, offM }) => offM <= BESIDE_M && atM > alongM + 1 && atM < alongM + LOOK_M;
  const stands = at(other);
  if (isAhead(stands)) return stands.atM - other.noseM - noseM - GAP_M;
  // its next metres lead onto this way, and it is there first
  let gone = 0;
  for (let i = 0; i < other.ahead.length; i += 1) {
    gone += distance(i === 0 ? other : other.ahead[i - 1], other.ahead[i]);
    const meets = at(other.ahead[i]);
    if (isAhead(meets)) return gone < meets.atM - alongM || (gone === meets.atM - alongM && other.isFirst) ? meets.atM - noseM - GAP_M : Infinity;
  }
  return Infinity;
}

/**
 * @param {{ points: { x, y }[], lengthM: number, holds: object[], toRunway: boolean }} route route.js's
 * @param {{ alongM: number, kt: number, noseM: number }} me
 * @param {{ isToTaxi: boolean, isHeld: boolean, mayCross: (ends: string[]) => boolean, mayEnter: boolean, mayTakeOff: boolean }} word
 * @param {{ x, y, noseM, isFirst: boolean, ahead: { x, y }[] }[]} others on the ground near it; `ahead` where it goes next, empty where that is
 *   not known; `isFirst`: of two equally near the other one goes
 * @returns {{ stopM: number|null, tower: 'TAXI'|'GO', why: 'WORD'|'RUNWAY'|'TRAFFIC'|'LINED_UP'|'SLOT'|null, shortOf: string[]|null, behindId?: string|null }} `stopM` null: as far as its
 *   way goes; `shortOf` the ends of the runway it stops short of; `behindId` the other it waits for
 */
function howFar(route, me, word, others) {
  const standsAt = me.alongM + stoppingM(me.kt);
  if (!word.isToTaxi || word.isHeld) return { stopM: standsAt, tower: 'TAXI', why: 'WORD', shortOf: null };
  const hold = heldAt(route.holds, me, word);
  const isOff = route.toRunway && word.mayTakeOff && hold === null;
  const isMadeSafe = !route.toRunway && route.slotM !== undefined && word.isSafe === false && me.alongM < route.slotM + OVER_M;
  const isInSlot = isMadeSafe || hold !== null && hold.toM === null && route.slotM !== undefined && me.alongM < route.slotM + OVER_M;
  const wordM = isInSlot ? route.slotM : hold ? shortOf(hold, me.noseM) : isOff ? Infinity : route.lengthM;
  // one that is already on the runway it takes off from does not wait for who is beside it
  const { atM: trafficM, id: behindId } = others.reduce((least, o) => { const atM = behind(route.points, me, o); return atM < least.atM ? { atM, id: o.id ?? null } : least; }, { atM: Infinity, id: null });
  const most = Math.min(wordM, trafficM);
  const isAtRunway = route.toRunway && me.alongM + me.noseM > route.holds.at(-1).atM - GOES_M;
  if (most === Infinity) return { stopM: null, tower: isAtRunway ? 'GO' : 'TAXI', why: null, shortOf: null };
  const isLinedUp = route.toRunway && hold === null && trafficM >= wordM;
  const why = trafficM < wordM ? 'TRAFFIC' : isMadeSafe ? 'SLOT' : hold ? 'RUNWAY' : isLinedUp && !isOff ? 'LINED_UP' : null;
  return { stopM: Math.max(most, 0), tower: isAtRunway && hold === null && word.mayEnter ? 'GO' : 'TAXI', why, shortOf: hold?.ends ?? null, behindId: why === 'TRAFFIC' ? behindId : null };
}

/** The ends of the runways it goes onto now or is on: nobody else is to go onto them by itself. `stopM` howFar's. */
function takes(route, { alongM, noseM }, stopM) {
  return route.holds.filter(h => alongM + noseM > h.atM - GOES_M && alongM - noseM <= (h.toM ?? Infinity) && (stopM === null || stopM + noseM > h.atM)).flatMap(h => h.ends);
}

module.exports = { howFar, takes, stoppingM, BESIDE_M };
