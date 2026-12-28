/* In front of every pilot's aircraft, and of every spot kept for players, a way out stays free (src/flight/ship/deck/way-out.js; docs/adr/0235). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const plan = require('../src/flight/ship/deck/plans/nimitz.js');
const { gap } = require('../src/flight/ship/deck/geometry.js');
const { gapOf } = require('../src/flight/ship/deck/outline.js');
const { layoutFor, placeNow } = require('../src/flight/ship/deck/layout.js');
const { waysOut, isOnWay } = require('../src/flight/ship/deck/way-out.js');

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
