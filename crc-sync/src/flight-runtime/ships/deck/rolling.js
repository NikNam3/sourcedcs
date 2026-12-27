'use strict';

// The jets of the air wing that are aircraft of the mission (docs/adr/0229): without fuel, so nothing on them runs, and moved by the hook in DCS (ground/hook.js)
// so that players see them roll. The mission names them as the display objects are named, `CRCDECK-<ship>-<side>`. Where each is to be is worked out of the
// fact `deckJets` once a second; nothing is kept here but what DCS has.
//   - DCS shows players such a jet moving only once it was told to start; those that come late are put there by DCS as soon as a spot is free
//   - one that is below, or that a player has taken, stands in the hangar, at a place of its own; a jet beyond those places is a display object
//   - a tow waits for a player, and for a tow that began before it, on its next metres
//   sees(d, answer)        what the look (dcs-deck-lua.js) found of them · asleep(d)  the sides still to be woken · woke(d, sides)
//   isRolling(d, side)     it is such a jet: no display object of it
//   work(d, values, units) the orders of this second · towedOf(d, jets)  { side: { alongM, isThere, isBlocked } } of the tows DCS shows

const W = require('../../../flight/ship/deck/way.js');
const G = require('../../../flight/ship/deck/geometry.js');

const AWAKE_MS = 5_000;                       // after it was told to start
const AHEAD_M = Object.freeze([2, 6, 10, 14, 18]);
const NEAR_M = 10, BESIDE_M = 0.5;            // nearer than that, and nearer than where it is now
const BLOCKED_MS = 60_000;

const wayKey = (jet) => `way ${jet.since}`;

/** @param {{ clock: { now() }, wallClock: { now() } }} d */
function createRolling({ clock, wallClock }) {
  let hook = null;
  const isUp = (d) => hook !== null && hook.isDeckUp() && d.rolling?.mission === hook.mission();
  const isRolling = (d, side) => d.rolling?.jets.has(side) ?? false;

  function sees(d, { shipId, wing = {} }) {
    const before = d.rolling?.jets, jets = new Map();
    for (const [side, id] of Object.entries(wing)) {
      const no = d.airWing.findIndex(j => j.side === side);
      if (no >= 0 && no < d.plan.hangar.places.length) jets.set(side, before?.get(side)?.id === id ? before.get(side) : { id, no, wokenAt: null, blockedAt: null });
    }
    d.rolling = { shipId, jets, mission: hook?.mission() ?? null };
  }

  const asleep = (d) => [...d.rolling?.jets ?? []].filter(([, j]) => j.id !== 0 && j.wokenAt === null).map(([side]) => side);
  const woke = (d, sides) => { for (const side of sides) if (isRolling(d, side)) d.rolling.jets.get(side).wokenAt = wallClock.now(); };

  const placed = ({ f, r, h }, up) => ({ key: `at ${[f, r, h, up].map(v => v.toFixed(1)).join(' ')}`, legs: [[[f, r, h]]], fastMs: W.FAST_MS, alongM: 0, isHeld: false, up });

  /** The place it is to stand at, or its way. */
  function orderFor(d, side) {
    const { plan, lifts } = d, jet = d.jets[side];
    if (jet.state === 'TOWED') {
      const way = W.wayOf(jet);
      return { key: wayKey(jet), legs: way.map(leg => leg.map(p => [p.f, p.r, p.h])), fastMs: W.FAST_MS, alongM: W.alongAfter(way, clock.now() - jet.since), isHeld: isBlocked(d, side, jet, way) };
    }
    if (jet.state === 'STANDING' || (jet.state === 'RIDING' && jet.isBelow)) return placed(jet.at, plan.upM);
    if (jet.state === 'RIDING' && lifts[jet.lift].state !== 'GOING_DOWN') return placed(jet.at, plan.hangar.upM); // it rides up on it
    const [f, r, h] = plan.hangar.places[d.rolling.jets.get(side).no];
    return placed({ f, r, h }, plan.hangar.upM);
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
    use(groundHook) { hook = groundHook; },
    /** Whether it has to be looked at which jets there are: another mission, or the hook has just come. */
    isStale: (d) => hook !== null && hook.isDeckUp() && d.rolling?.mission !== hook.mission(),
    work(d, { jets, lifts }, units) {
      if (!isUp(d)) return;
      const deck = { ...d, jets, lifts, units };
      for (const [side, { id, wokenAt }] of d.rolling.jets) {
        if (jets[side] && wokenAt !== null && wallClock.now() - wokenAt >= AWAKE_MS) hook.moveOnDeck(id, { shipId: d.rolling.shipId, ...orderFor(deck, side) });
      }
    },
    towedOf(d, jets) {
      if (!isUp(d)) return {};
      return Object.fromEntries([...d.rolling.jets].flatMap(([side, { id, blockedAt }]) => {
        const seen = hook.onDeck(id);
        return jets[side]?.state === 'TOWED' && seen?.key === wayKey(jets[side])
          ? [[side, { alongM: seen.alongM, isThere: seen.isThere, isBlocked: blockedAt !== null && wallClock.now() - blockedAt >= BLOCKED_MS }]] : [];
      }));
    },
  };
}

module.exports = { createRolling };
