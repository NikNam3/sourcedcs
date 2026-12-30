'use strict';

// The jets of the air wing that are aircraft of the mission (docs/adr/0229): without fuel, so nothing on them runs, and moved by the hook in DCS (ground/hook.js)
// so that players see them roll. The mission names them as the display objects are named, `CRCDECK-<ship>-<side>`. Where each is to be is worked out of the
// fact `deckJets` once a second; nothing is kept here but what DCS has.
//   - DCS shows players such a jet moving only once it was told to start; those that come late are put there by DCS as soon as a spot is free
//   - one that is below, or that a player has taken, stands in the hangar, at a place of its own, and rolls there too
//   - none is put at its place before all that DCS has room for are there: DCS puts those that come late where nobody stands, which may be another's place. Then all
//     move in one moment
//   - one that DCS does not have any more was destroyed: `lostOf`, and no display object takes its place
//   - a tow waits for a person or a tug on its next metres (docs/adr/0237), for a player whose aircraft, wings open, is on its next metres, and for one that moves near them, whichever way; for a tow that began before
//     it, for one it would run into, for a jet that stands on them, and before an elevator that is not up: it never goes through one. Another way is found
//     meanwhile (deck/tows.js rerouteDue), but not for one that only waits for its own elevator
//   sees(d, answer)        what the look (dcs-deck-lua.js) found of them · asleep(d)  the sides still to be woken · woke(d, sides)
//   isRolling(d, side)     it is such a jet, or was: no display object of it · isSettled(d)  no more of them come by themselves · lostOf(d)  the sides of those destroyed
//   work(d, values, units) the orders of this second, `units` [{ unit, type, f, r, h }] the pilots' aircraft on deck · towedOf(d, jets)  { side: { alongM, isThere, isHeld, isBlocked, isStuck } } of the tows DCS shows

const W = require('../../../flight/ship/deck/way.js');
const G = require('../../../flight/ship/deck/geometry.js');
const { endsBeside, waitsAt } = require('../../../flight/ship/deck/tows.js');
const { isOverAny } = require('../../../flight/ship/deck/opening.js');
const { isLoose } = require('../../../flight/ship/deck/room.js');
const { hullOf, isTouching } = require('../../../flight/ship/deck/way-room.js');
const { gapOf } = require('../../../flight/ship/deck/outline.js');
const { crewAt } = require('../../../flight/ship/deck/tow-track.js');
const C = require('../../../flight/ship/deck/crew-room.js');
const { needOf, awayFrom } = require('../../../flight/ship/deck/crew-near.js');

const AWAKE_MS = 5_000;                       // after it was told to start
const AHEAD_M = Object.freeze([2, 4, 6, 8, 10, 12, 14, 16, 18]);
const AROUND_M = Object.freeze([-4, 0, 4]), NEXT_FEW = 3; // so exactly it is known where another tow will be; the metres next to it, of AHEAD_M
const NEAR_M = 10, BESIDE_M = 0.5, LESS_M = 0.05;            // nearer than that, and nearer than where it is now
const CLEAR_M = 2;                            // between a towed jet and a pilot's, wing to wing
const MOVES_M = 1, MOVES_IN_MS = 3_000, MOVES_NEAR_M = 40, MOVED_MS = 5_000; // so much in so long is taxiing; from the next metres; until so long after it stopped
const BLOCKED_MS = 15_000, STUCK_MS = 120_000, STANDS_MS = 200_000, LONGEST_MS = 900_000; // another way is looked for; its tow is broken off, after so long at one place whatever other ways it was given, and after so long to one place however it moves
const TUG_CLEAR_M = 1.6;                       // from the middle of its tug to one that is held
const WALKER_M = 20, WALKERS_NEXT = 4;          // people and tugs so near are looked at, on so many of the next places
const FRESH_MS = 3_000;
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
      if (d.airWing.some(j => j.side === side) && !lost.has(side)) jets.set(side, before?.get(side)?.id === id ? before.get(side) : { id, wokenAt: null, blockedAt: null, isWaiting: false, missingAt: null });
    }
    const isNew = [...jets].some(([side, { id }]) => id !== 0 && before?.get(side)?.id !== id);
    d.rolling = { shipId, jets, lost, mission, isSettled: last?.isSettled || !isMoreToCome || !isNew, isPlaced: last?.isPlaced ?? false, pilots: last?.pilots };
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

  /** How far along a new order begins: at its start, but for one that crc-sync gives again after it was away. */
  const begunM = (way, jet) => (clock.now() - jet.since < FRESH_MS ? 0 : W.alongAfter(way, clock.now() - jet.since));

  /** The place it is to stand at, or its way. */
  function orderFor(d, side) {
    const { plan, lifts } = d, jet = d.jets[side];
    if (jet.state === 'TOWED') {
      const way = W.wayOf(jet);
      return { key: wayKey(jet), legs: way.map(leg => leg.map(p => [p.f, p.r, p.h])), fastMs: W.FAST_MS, alongM: begunM(way, jet), isHeld: isBlocked(d, side, jet, way) };
    }
    if (jet.state === 'HANGAR' && jet.since !== null) {
      const way = W.wayOf(jet);
      return { key: wayKey(jet), legs: way.map(leg => leg.map(p => [p.f, p.r, p.h])), fastMs: W.FAST_MS, alongM: W.alongAfter(way, clock.now() - jet.since), isHeld: false, up: plan.hangar.upM };
    }
    if (jet.state === 'STANDING' || (jet.state === 'RIDING' && jet.isBelow)) return placed(jet.at, plan.upM);
    if (jet.state === 'RIDING' && lifts[jet.lift].state !== 'GOING_DOWN') return placed(jet.at, plan.hangar.upM); // it rides up on it
    return jet.at && placed(jet.at, plan.hangar.upM);
  }

  /** When each pilot's aircraft moved last, by where it was some seconds ago: what is measured of one that stands is not the same to the metre each time. */
  function watch(d, units) {
    const last = d.rolling.pilots ?? new Map(), now = wallClock.now();
    d.rolling.pilots = new Map(units.map((u) => {
      const { seen = [], movedAt = -Infinity } = last.get(u.unit) ?? {}, kept = seen.filter(s => now - s.at <= MOVES_IN_MS);
      return [u.unit, { seen: [...kept, { f: u.f, r: u.r, at: now }], movedAt: kept.length && G.gap(kept[0], u) > MOVES_M ? now : movedAt }];
    }));
  }

  /** Whether a pilot's aircraft is in the way at one of the places `next`, or moves near them. */
  function isPilotInWay(d, type, here, next) {
    const room = (p, hull) => Math.min(...hullOf({ ...p, type }).flatMap(a => hull.map(b => G.gap(a, b) - a.reach - b.reach)));
    return d.units.some((u) => {
      if (wallClock.now() - d.rolling.pilots.get(u.unit).movedAt < MOVED_MS && [here, ...next].some(p => G.gap(p, u) < MOVES_NEAR_M)) return true;
      const hull = hullOf(u), now = room(here, hull);
      return next.some((p) => { const then = room(p, hull); return then < CLEAR_M && then < now - BESIDE_M; });
    });
  }

  /** Tugs and people but for those who go with a tow: { p, need, side }. */
  function walkersOf(deck) {
    const at = C.placesOf(deck, clock.now()), { tugs, carts, people, jobs } = deck.teams, all = { ...tugs, ...carts, ...people };
    deck.teamsOf = Object.fromEntries(Object.entries(jobs).filter(([, j]) => j.state === 'TOWING').map(([side, j]) => [side, [j.tug, ...j.people].map(id => ({ p: at[id], need: needOf(all[id]) }))]));
    return Object.entries(all).filter(([, m]) => jobs[m.side]?.state !== 'TOWING').map(([id, m]) => ({ p: at[id], need: needOf(m) }));
  }
  /** Whether somebody is under it, or before its tug, on the next metres, nearer than now. */
  const isOnSomebody = (d, type, here, next) => d.walkers.some(({ p, need }) => next.some(q => G.gap(q, p) < WALKER_M && ((awayFrom({ ...q, type }, p) < need && awayFrom({ ...q, type }, p) < awayFrom({ ...here, type }, p) - LESS_M)
    || (C.isAtTug({ ...q, type }, p, need) && !C.isAtTug({ ...here, type }, p, need)))));

  /** How far it has come on its way. What the hook last said may be of the way before: then it is still at the start of this one. */
  function comeAlong(d, side, jet) {
    const known = d.rolling.jets.get(side), seen = known ? hook.onDeck(known.id) : null;
    return seen?.key === wayKey(jet) && Number.isFinite(seen.alongM) ? seen.alongM : 0;
  }

  function isBlocked(d, side, jet, way) {
    const known = d.rolling.jets.get(side), seen = hook.onDeck(known.id);
    if (seen?.key !== wayKey(jet) || seen.isThere) {
      known.blockedAt = null; known.isWaiting = false;
      return seen?.key !== wayKey(jet) && isOnSomebody(d, jet.type, W.along(way, 0), AHEAD_M.slice(0, WALKERS_NEXT).map(m => W.along(way, Math.min(W.lengthOf(way), m)))); // the first metres of a new way
    }
    const end = W.lengthOf(way), here = W.along(way, seen.alongM), next = AHEAD_M.map(m => W.along(way, Math.min(end, seen.alongM + m)));
    /** Whether it comes nearer to that one there than it may; one that is as near already gets away from it. */
    const isInto = (q, o, ends) => isTouching({ ...q, type: jet.type }, o, ends) && gapOf({ ...q, type: jet.type }, o) < gapOf({ ...here, type: jet.type }, o) - LESS_M;
    const isInWay = (q, o) => (G.gap(o, q) < NEAR_M && G.gap(o, q) < G.gap(o, here) - BESIDE_M) || isInto(q, o, []);
    /** Whether it would run into that tow: where it stands, held itself, or where it will be when this one gets there, some metres more or less. The one that began earlier trusts the other to stop, but for the nearest metres. */
    const isMet = ([s, j]) => {
      if (j.since < jet.since && isOnSomebody({ walkers: d.teamsOf?.[s] ?? [] }, jet.type, here, next.slice(0, WALKERS_NEXT))) return true;
      const { isWaiting, blockedAt } = d.rolling.jets.get(s), its = W.wayOf(j), from = comeAlong(d, s, j), until = W.lengthOf(its), isOlder = j.since < jet.since || (j.since === jet.since && s < side);
      const at = (m) => ({ ...W.along(its, Math.min(until, Math.max(from, from + m))), type: j.type });
      if (isWaiting || blockedAt !== null) return next.some(q => isInWay(q, at(0)));
      return next.slice(0, isOlder ? next.length : NEXT_FEW).some((q, i) => AROUND_M.some(by => isInWay(q, at(AHEAD_M[i] + by))));
    };
    const towed = Object.entries(d.jets).filter(([s, j]) => s !== side && j.state === 'TOWED' && isRolling(d, s));
    /** Whether its tug, where it really goes, runs into a tow that is held. */
    const job = d.teams?.jobs[side], tugAt = (m) => crewAt(d, side, job, Math.min(end, m))[job.tug], held = job?.state !== 'TOWING' ? [] : towed.filter(([s]) => { const k = d.rolling.jets.get(s); return k.isWaiting || k.blockedAt !== null; }).map(([s, j]) => ({ ...W.along(W.wayOf(j), comeAlong(d, s, j)), type: j.type }));
    const isTugInto = held.some(o => { const now = awayFrom(o, tugAt(seen.alongM)); return AHEAD_M.slice(0, WALKERS_NEXT).some(m => { const then = awayFrom(o, tugAt(seen.alongM + m)); return then < TUG_CLEAR_M && then < now - LESS_M; }); });
    const standing = Object.entries(d.jets).filter(([s, j]) => s !== side && j.state === 'STANDING').map(([, j]) => ({ ...j.at, type: j.type, isLoose: isLoose(j) }));
    const isBeforeHole = waitsAt(d, way, seen.alongM, jet.type) <= seen.alongM, is = isBeforeHole || isPilotInWay(d, jet.type, here, next) || isTugInto || isOnSomebody(d, jet.type, here, next.slice(0, WALKERS_NEXT)) || towed.some(isMet) || (seen.alongM < end && next.some(p => standing.some(o => isInto(p, o, endsBeside(jet, o)))));
    known.isWaiting = isBeforeHole && isOverAny(d, { ...jet.to, type: jet.type }); // the elevator it goes to comes: no other way helps, and it is not stuck
    known.blockedAt = is && !known.isWaiting ? known.blockedAt ?? wallClock.now() : null;
    const goal = `${jet.to.f} ${jet.to.r}`;
    if (known.isWaiting || known.tow?.goal !== goal) known.tow = { goal, at: wallClock.now() };
    if (!is || known.isWaiting || !known.stood || G.gap(known.stood, here) > MOVES_M) known.stood = { f: here.f, r: here.r, at: wallClock.now() };
    return is;
  }

  return {
    sees, asleep, woke, isRolling,
    isSettled: (d) => d.rolling?.isSettled ?? true,
    lostOf: (d) => [...d.rolling?.lost ?? []],
    use(groundHook) { hook = groundHook; },
    /** Whether it has to be looked at which jets there are: another mission, or the hook has just come. */
    isStale: (d) => hook !== null && hook.isDeckUp() && d.rolling?.mission !== hook.mission(),
    work(d, { jets, lifts, teams = null }, units) {
      if (!isUp(d)) return;
      watch(d, units);
      const deck = { ...d, jets, lifts, units, teams, towed: teams ? this.towedOf(d, jets) : {} }, there = [...d.rolling.jets].filter(([, { id }]) => id !== 0);
      d.rolling.isPlaced ||= d.rolling.isSettled && there.every(([, known]) => isAwake(known));
      if (!d.rolling.isPlaced) return;
      deck.walkers = teams ? walkersOf(deck) : [];
      for (const [side, known] of there) {
        if (!jets[side] || !isAwake(known)) continue;
        if (jets[side].state !== 'TOWED') known.tow = null; // the next tow is another one
        const order = orderFor(deck, side);
        if (order) hook.moveOnDeck(known.id, { shipId: d.rolling.shipId, ...order });
        if (isMissing(known)) { d.lookedAt = -Infinity; known.missingAt = null; }
      }
    },
    towedOf(d, jets) {
      if (!isUp(d)) return {};
      return Object.fromEntries([...d.rolling.jets].flatMap(([side, { id, blockedAt, isWaiting, stood, tow }]) => {
        const seen = hook.onDeck(id);
        return ['TOWED', 'HANGAR'].includes(jets[side]?.state) && jets[side].since !== null && seen?.key === wayKey(jets[side])
          ? [[side, { alongM: seen.alongM, isThere: seen.isThere, isHeld: isWaiting || blockedAt !== null, isBlocked: blockedAt !== null && wallClock.now() - blockedAt >= BLOCKED_MS, isStuck: blockedAt !== null && (wallClock.now() - blockedAt >= STUCK_MS || wallClock.now() - stood.at >= STANDS_MS || (tow && wallClock.now() - tow.at >= LONGEST_MS)) }]] : [];
      }));
    },
  };
}

module.exports = { createRolling };
