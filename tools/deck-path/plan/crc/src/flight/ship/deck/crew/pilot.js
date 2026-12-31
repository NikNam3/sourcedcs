'use strict';

// A jet with a pilot on deck: what it does, measured anew each second, and what became of what he was told (state pages A and Z). Pure. The plan follows him, never the other way round.
//   What he was told is the launch list's (facts/ship-aircraft/launch.js: up and ready, his catapult, `told`) and, after a landing, the place to park; here is only what those do not know.
//   stateOf(seen)            COLD · RUNNING · ROLLING · ON_CATAPULT · AIRBORNE · IN_THE_WIRES · GONE. Every one can follow every other
//     seen   what DCS shows of him, or null: { kt, isAirborne, hasEngines (null: not known), isInWires, catapult }
//   follow(pilot, seen, now, isHeld)   Pilot { state, at, stoodSince, seenAt, isComing, warned }, `pilot` null: he has just appeared. While what he waits for is ours his time stands still, it does not begin
//                            anew: directors who come one after the other for one who sleeps would keep him there for ever. `isComing`: he does what he was told, or has not stood too long
//   dueOf(pilot, where, now) what is due of one who stands: null, { what: 'GIVE_UP' } his way is free for others, { what: 'WARN', leftMin }, { what: 'REMOVE' }
//     where  { isTold, isHeld, isInWay, hasHandler }   `isHeld`: a director shows him STOP, or his way is shut · `isInWay`: on a catapult, in the landing area or on a way
//   rests(pilot, now)        he has nothing to do: his time begins anew when he has
//   removable(pilot, now)    HANDLER may remove him: he was warned a minute ago

const MIN = 60_000;
const ROLLS_KT = 1.5, STANDS_M = 2;
const GIVE_UP_MS = 2 * MIN, REMOVE_MS = 15 * MIN, WARN_LEFT_MIN = Object.freeze([5, 1]), WARNED_MS = 1 * MIN;

function stateOf(seen) {
  if (!seen) return 'GONE';
  if (seen.isAirborne) return 'AIRBORNE';
  if (seen.isInWires) return 'IN_THE_WIRES';
  if (seen.catapult !== null) return 'ON_CATAPULT';
  if (seen.kt >= ROLLS_KT) return 'ROLLING';
  return seen.hasEngines === false ? 'COLD' : 'RUNNING';
}

const NEW = Object.freeze({ isComing: true, warned: Object.freeze([]) });
function follow(pilot, seen, now, isHeld = false) {
  const state = stateOf(seen), at = seen ? { f: seen.f, r: seen.r } : null;
  // slow creeping counts as well: he has moved once he is some metres from where he stood
  const hasMoved = !pilot?.at || !at || state === 'AIRBORNE' || Math.hypot(at.f - pilot.at.f, at.r - pilot.at.r) > STANDS_M;
  return hasMoved ? { ...NEW, state, at, stoodSince: now, seenAt: now } : { ...pilot, state, seenAt: now, stoodSince: isHeld ? pilot.stoodSince + now - pilot.seenAt : pilot.stoodSince };
}

function dueOf(pilot, { isTold, isHeld, isInWay, hasHandler }, now) {
  const stoodMs = now - pilot.stoodSince;
  if (['GONE', 'AIRBORNE'].includes(pilot.state) || isHeld || !(isTold || isInWay)) return null;
  if (!hasHandler) {
    if (stoodMs >= REMOVE_MS) return pilot.warned.length ? { what: 'REMOVE' } : { what: 'WARN', leftMin: 1 }; // never without a word before
    const leftMin = WARN_LEFT_MIN.findLast(m => stoodMs >= REMOVE_MS - m * MIN);
    if (leftMin !== undefined && !pilot.warned.some(w => w.leftMin <= leftMin)) return { what: 'WARN', leftMin };
  }
  return isTold && pilot.isComing && stoodMs >= GIVE_UP_MS ? { what: 'GIVE_UP' } : null;
}

const warn = (pilot, leftMin, now) => ({ ...pilot, warned: [...pilot.warned, { leftMin, at: now }] });
const giveUp = (pilot) => ({ ...pilot, isComing: false });
const rests = (pilot, now) => ({ ...pilot, stoodSince: now, isComing: true, warned: NEW.warned });
const removable = (pilot, now) => pilot.warned.some(w => now - w.at >= WARNED_MS);

module.exports = { stateOf, follow, dueOf, warn, giveUp, rests, removable };
