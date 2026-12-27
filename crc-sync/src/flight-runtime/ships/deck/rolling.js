'use strict';

// The jets of the air wing that are aircraft of the mission (docs/adr/0229): without fuel, so nothing on them runs, and moved by the hook in DCS (ground/hook.js)
// so that players see them roll. The mission names them as the display objects are named, `CRCDECK-<ship>-<side>`. Where each is to be is worked out of the
// fact `deckJets` once a second; nothing is kept here but what DCS has.
//   - DCS shows players such a jet moving only once it was told to start; those that come late are put there by DCS as soon as a spot is free
//   - one that is below, or that a player has taken, stands in the hangar, at a place of its own, and rolls there too
//   - none is put at its place before all that DCS has room for are there: DCS puts those that come late where nobody stands, which may be another's place. Then all
//     move in one moment
//   - one that DCS does not have any more was destroyed: `lostOf`, and no display object takes its place
//   - a tow waits for a player, and for a tow that began before it, on its next metres
//   sees(d, answer)        what the look (dcs-deck-lua.js) found of them · asleep(d)  the sides still to be woken · woke(d, sides)
//   isRolling(d, side)     it is such a jet, or was: no display object of it · isSettled(d)  no more of them come by themselves · lostOf(d)  the sides of those destroyed
//   work(d, values, units) the orders of this second · towedOf(d, jets)  { side: { alongM, isThere, isHeld, isBlocked } } of the tows DCS shows

const W = require('../../../flight/ship/deck/way.js');
const G = require('../../../flight/ship/deck/geometry.js');

const AWAKE_MS = 5_000;                       // after it was told to start
const AHEAD_M = Object.freeze([2, 6, 10, 14, 18]);
const NEAR_M = 10, BESIDE_M = 0.5;            // nearer than that, and nearer than where it is now
const BLOCKED_MS = 60_000;
const MISSING_MS = 10_000;                    // the hook has said nothing of it for so long: it is looked for

const wayKey = (jet) => `way ${jet.since}`;

/** @param {{ clock: { now() }, wallClock: { now() } }} d */
function createRolling({ clock, wallClock }) {
  let hook = null;
  const isUp = (d) => hook !== null && hook.isDeckUp() && d.rolling?.mission === hook.mission();
  const isRolling = (d, side) => (d.rolling?.jets.has(side) || d.rolling?.lost.has(side)) ?? false;

  function sees(d, { shipId, wing = {}, isMoreToCome = false }) {
    const mission = hook?.mission() ?? null, last = d.rolling?.mission === mission ? d.rolling : null, before = last?.jets, jets = new Map(), lost = new Set(last?.lost);
    for (const [side, { id }] of before ?? []) if (id !== 0 && !wing[side]) { lost.add(side); hook?.dropOnDeck(id); }
    for (const [side, id] of Object.entries(wing)) {
      const no = d.airWing.findIndex(j => j.side === side);
      if (no >= 0 && no < d.plan.hangar.places.length && !lost.has(side)) jets.set(side, before?.get(side)?.id === id ? before.get(side) : { id, no, wokenAt: null, blockedAt: null, missingAt: null });
    }
    const isNew = [...jets].some(([side, { id }]) => id !== 0 && before?.get(side)?.id !== id);
    d.rolling = { shipId, jets, lost, mission, isSettled: last?.isSettled || !isMoreToCome || !isNew, isPlaced: last?.isPlaced ?? false };
  }

  const asleep = (d) => [...d.rolling?.jets ?? []].filter(([, j]) => j.id !== 0 && j.wokenAt === null).map(([side]) => side);
  const woke = (d, sides) => { for (const side of sides) if (isRolling(d, side)) d.rolling.jets.get(side).wokenAt = wallClock.now(); };

  const isAwake = ({ wokenAt }) => wokenAt !== null && wallClock.now() - wokenAt >= AWAKE_MS;

  /** The hook lets go of one that DCS does not have any more. */
  function isMissing(known) {
    known.missingAt = hook.onDeck(known.id) === null ? known.missingAt ?? wallClock.now() : null;
    return known.missingAt !== null && wallClock.now() - known.missingAt >= MISSING_MS;
  }

  const placed = ({ f, r, h }, up) => ({ key: `at ${[f, r, h, up].map(v => v.toFixed(1)).join(' ')}`, legs: [[[f, r, h]]], fastMs: W.FAST_MS, alongM: 0, isHeld: false, up });

  /** The place it is to stand at, or its way. */
  function orderFor(d, side) {
    const { plan, lifts } = d, jet = d.jets[side];
    if (jet.state === 'TOWED') {
      const way = W.wayOf(jet);
      return { key: wayKey(jet), legs: way.map(leg => leg.map(p => [p.f, p.r, p.h])), fastMs: W.FAST_MS, alongM: W.alongAfter(way, clock.now() - jet.since), isHeld: isBlocked(d, side, jet, way) };
    }
    if (jet.state === 'HANGAR' && jet.since !== null) {
      const way = W.wayOf(jet);
      return { key: wayKey(jet), legs: way.map(leg => leg.map(p => [p.f, p.r, p.h])), fastMs: W.FAST_MS, alongM: W.alongAfter(way, clock.now() - jet.since), isHeld: false, up: plan.hangar.upM };
    }
    if (jet.state === 'STANDING' || (jet.state === 'RIDING' && jet.isBelow)) return placed(jet.at, plan.upM);
    if (jet.state === 'RIDING' && lifts[jet.lift].state !== 'GOING_DOWN') return placed(jet.at, plan.hangar.upM); // it rides up on it
    return jet.at && placed(jet.at, plan.hangar.upM);
  }

  function isBlocked(d, side, jet, way) {
    const known = d.rolling.jets.get(side), seen = hook.onDeck(known.id);
    if (seen?.key !== wayKey(jet) || seen.isThere) { known.blockedAt = null; return false; }
    const end = W.lengthOf(way), here = W.along(way, seen.alongM), next = AHEAD_M.map(m => W.along(way, Math.min(end, seen.alongM + m)));
    const isInWay = (p) => next.some(q => G.gap(p, q) < NEAR_M && G.gap(p, q) < G.gap(p, here) - BESIDE_M);
    const before = Object.entries(d.jets).filter(([s, j]) => s !== side && j.state === 'TOWED' && isRolling(d, s) && (j.since < jet.since || (j.since === jet.since && s < side)))
      .map(([s]) => hook.onDeck(d.rolling.jets.get(s).id)).filter(Boolean);
    const is = [...d.units, ...before].some(isInWay);
    known.blockedAt = is ? known.blockedAt ?? wallClock.now() : null;
    return is;
  }

  return {
    sees, asleep, woke, isRolling,
    isSettled: (d) => d.rolling?.isSettled ?? true,
    lostOf: (d) => [...d.rolling?.lost ?? []],
    use(groundHook) { hook = groundHook; },
    /** Whether it has to be looked at which jets there are: another mission, or the hook has just come. */
    isStale: (d) => hook !== null && hook.isDeckUp() && d.rolling?.mission !== hook.mission(),
    work(d, { jets, lifts }, units) {
      if (!isUp(d)) return;
      const deck = { ...d, jets, lifts, units }, there = [...d.rolling.jets].filter(([, { id }]) => id !== 0);
      d.rolling.isPlaced ||= d.rolling.isSettled && there.every(([, known]) => isAwake(known));
      if (!d.rolling.isPlaced) return;
      for (const [side, known] of there) {
        if (!jets[side] || !isAwake(known)) continue;
        const order = orderFor(deck, side);
        if (order) hook.moveOnDeck(known.id, { shipId: d.rolling.shipId, ...order });
        if (isMissing(known)) { d.lookedAt = -Infinity; known.missingAt = null; }
      }
    },
    towedOf(d, jets) {
      if (!isUp(d)) return {};
      return Object.fromEntries([...d.rolling.jets].flatMap(([side, { id, blockedAt }]) => {
        const seen = hook.onDeck(id);
        return ['TOWED', 'HANGAR'].includes(jets[side]?.state) && jets[side].since !== null && seen?.key === wayKey(jets[side])
          ? [[side, { alongM: seen.alongM, isThere: seen.isThere, isHeld: blockedAt !== null, isBlocked: blockedAt !== null && wallClock.now() - blockedAt >= BLOCKED_MS }]] : [];
      }));
    },
  };
}

module.exports = { createRolling };
