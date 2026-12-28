/* In front of every pilot's aircraft, and of every spot kept for players, a way out stays free (src/flight/ship/deck/way-out.js; docs/adr/0235). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const plan = require('../src/flight/ship/deck/plans/nimitz.js');
const { gap } = require('../src/flight/ship/deck/geometry.js');
const { gapOf } = require('../src/flight/ship/deck/outline.js');
const { layoutFor, placeNow } = require('../src/flight/ship/deck/layout.js');
const { landingRoom } = require('../src/flight/ship/deck/room.js');
const { waysOut, isOnWay, keptWays, pilotWays } = require('../src/flight/ship/deck/way-out.js');

const TYPES = ['E2', 'E2', 'S3', ...Array(7).fill('F14'), ...Array(13).fill('FA18')], SETS = ['LAUNCH', 'RECOVERY', 'BOTH'];
const STANDING = { state: 'STANDING', at: { f: 0, r: 0, h: 0 }, to: null, queue: null, isBelow: false, isLanded: false, isByHand: false, isLeft: false, mark: null };
const lifts = Object.fromEntries(Object.keys(plan.elevators).map(no => [no, { state: 'AT_DECK', since: null }]));
const at = ([f, r, h]) => ({ f, r, h }), spots = Object.keys(plan.spots);
const pilotOn = (no, type = 'FA-18C_hornet') => ({ unit: `P${no}`, type, ...at(plan.spots[no]) });

function respot(deck, setFor, more = {}) {
  const jets = structuredClone(deck.jets);
  for (const { side, to } of layoutFor({ ...deck, setFor }, setFor, more)) Object.assign(jets[side], to ? { at: to } : { state: 'HANGAR', at: null });
  return { ...deck, setFor, jets };
}
const anew = (setFor, units) => respot({ plan, setFor, units, landers: 0, lifts, towed: {}, jets: Object.fromEntries(TYPES.map((type, i) => [String(100 + i), { ...STANDING, type }])) }, setFor, { isAnew: true });
const parked = (deck) => Object.entries(deck.jets).filter(([, j]) => j.state === 'STANDING').map(([side, j]) => ({ side, ...j.at, type: j.type }));

/** Every catapult one gets to from there with no cold jet on deck, it gets to as they stand; and no true outline comes near on the way. */
function assertOut(deck, label) {
  const cold = parked(deck), pilots = deck.units, kept = plan.keep[deck.setFor].filter(no => !pilots.some(u => gap(u, at(plan.spots[no])) < 9)).map(no => pilotOn(no));
  for (const one of [...pilots, ...kept]) {
    const from = at([one.f, one.r, one.h]), others = [...pilots, ...kept].filter(o => o !== one);
    const empty = waysOut(plan, deck.setFor, from, others), now = waysOut(plan, deck.setFor, from, [...others, ...cold]);
    assert.ok(empty.some(Boolean), `${label}: ${one.unit} gets nowhere on an empty deck`);
    empty.forEach((way, i) => assert.ok(!way || now[i], `${label}: ${one.unit} is shut in, goal ${i}`));
    for (const p of now.filter(Boolean).flat()) for (const o of cold) {
      assert.ok(gapOf({ ...p, type: 'F14' }, o) >= 0.5, `${label}: ${one.unit} touches ${o.side}`);
    }
  }
}

for (const setFor of SETS) {
  test(`${setFor}: with a player on any spot, those on the elevators too, everybody gets out: packed anew, and set from another setting`, () => {
    const before = anew(SETS[(SETS.indexOf(setFor) + 1) % 3], []);
    for (const no of [null, ...spots]) {
      const units = no ? [pilotOn(no, Number(no) % 2 ? 'FA-18C_hornet' : 'F-14B')] : [];
      assertOut(anew(setFor, units), `${setFor}, a player on ${no}`);
      assertOut(respot({ ...before, units }, setFor), `${setFor} from another, a player on ${no}`);
    }
  });
}

test('a jet whose tow begins gets no place on the way either', () => {
  const deck = anew('BOTH', [pilotOn(12)]), side = Object.keys(deck.jets).find(s => deck.jets[s].state === 'HANGAR'), ways = waysOut(plan, 'BOTH', at(plan.spots[12]), parked(deck)).filter(Boolean).flat();
  for (const s of parked(deck).slice(0, 5).map(j => j.side)) deck.jets[s] = { ...deck.jets[s], state: 'HANGAR', at: null }; // room for some
  deck.jets[side] = { ...STANDING, type: deck.jets[side].type, at: { f: 100, r: 0, h: 180 }, queue: 1 };
  const seen = [];
  placeNow(deck, side, (to) => { seen.push(to); return null; });
  assert.ok(seen.length > 0 && seen.every(p => !isOnWay(ways, p, deck.jets[side].type)));
});

test("the tanker's way from its spot to its catapult is free, as measured on the ship, its wings open from where it swings in; also when it stands on another spot, and while the deck is set for a recovery", () => {
  const as = (p) => ({ ...p, type: p.f < 32 ? 'S3' : 'S3_OPEN' }), track = [[-11, 30, -90], [6, 9, -30], [32, 8, 0], [36, 11, 37], [43, 19, 49], [49, 19, 0], [55, 19, 0], [59, 18, -5]].map(at); // ahead, right; headed as it went
  const isClear = (deck, label) => { for (const p of track) for (const o of parked(deck)) assert.ok(gapOf(as(p), o) >= 0.9, `${label}: ${o.side} at ${o.f}/${o.r}, tanker at ${p.f}/${p.r}`); };
  for (const setFor of ['LAUNCH', 'BOTH']) {
    isClear(anew(setFor, []), setFor);
    const deck = anew(setFor, []);
    assert.equal(isOnWay(keptWays(plan, setFor), { f: 46, r: 33, h: -90 }, 'E2'), true, 'the Hawkeye on F3 that had to be towed off');
    isClear(respot({ ...anew('RECOVERY', []), units: [] }, setFor), `${setFor} after a recovery`);
    const onSix = { ...deck, units: [pilotOn(5), pilotOn(6, 'S-3B Tanker')] }, way = pilotWays(onSix, setFor, []);
    assert.ok(way.some(p => p.by && gap(p, at(plan.catapults[2])) < 3), 'from 6 it goes to 2');
  }
  const late = respot({ ...anew('LAUNCH', []), units: [pilotOn(5, 'S-3B Tanker')] }, 'RECOVERY');
  isClear(late, 'set for a recovery with the tanker still on deck');
});

test('a jet that lands is offered a place where it touches nobody, by true outlines', () => {
  for (const setFor of SETS) {
    const deck = { ...anew(setFor, []), landers: 2 }, places = landingRoom(deck);
    if (setFor !== 'LAUNCH') assert.ok(places.length >= 4, `${setFor}: one for each pilot and two more, ${places.length}`);
    for (const p of places) for (const o of parked(deck)) assert.ok(gapOf({ ...p, type: 'FA18' }, o) >= 0.5, `${setFor}: ${p.f}/${p.r} and ${o.side}`);
  }
});
