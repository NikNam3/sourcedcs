// What MARSHAL is proposed for a jet that comes back: angels, approach, and the next word in its line (src/flight/ship/marshal-stack.js,
// src/flight/suggest/ship-next-in.js), walked from the check-in to its approach with one press each; the landing area that prepares itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { shipKit, SHIP } from './helpers/ship-kit.mjs';

const require = createRequire(import.meta.url);
const { approachTimes, toCheckIn } = require('../src/flight/ship/proposals.js');
const { angelsFor, approachesFor } = require('../src/flight/ship/marshal-stack.js');
const { nextIn } = require('../src/flight/suggest/ship-next-in.js');
const { suggestFor } = require('../src/flight/suggest/index.js');
const { shipInputs } = require('../src/flight/ship/due.js');

const [PRIFLY, MARSHAL, STRIKE] = ['CV_PRIFLY', 'CV_MARSHAL', 'CV_STRIKE'];
const MIN = 60_000, T = (h, m) => (h * 60 + m) * MIN;
const ok = (out) => { assert.ok(out.item, JSON.stringify(out)); return out; };
const tick = (k) => { for (const i of shipInputs(k.world(), k.lookups, k.now())) ok(k.apply(i)); };

function setUp(n, count, { by = MARSHAL, startIn = 0, kind = 'RECOVERY' } = {}) {
  const k = shipKit({ now: T(14, 0) });
  if (n !== 1) ok(k.type(PRIFLY, SHIP, `CASE ${n}`));
  ok(k.as('CV_BRIDGE', SHIP, 'airPlan', 'add', { kind, startAt: T(14, startIn) }));
  const jets = Array.from({ length: count }, (_, i) => {
    const f = k.fly(`DAGGER${i + 1}1`, { altFt: 15000 });
    ok(k.asFlight(by, f, 'control', 'take'));
    const { id } = Object.values(k.world().shipAircraft).find(a => a.flightId === f);
    ok(k.type(by, id, 'CKIN 5.5'));
    return { f, id };
  });
  const lookups = { ...k.lookups, staffed: () => true };
  return { k, jets, angels: () => jets.map(j => angelsFor(k.world(), SHIP)[j.id] ?? null), next: () => jets.map(j => nextIn(k.world(), SHIP, { now: k.now(), lookups })[j.id] ?? null),
    letters: () => { const p = approachesFor(k.world(), SHIP, approachTimes(k.world(), SHIP, k.now())); return jets.map(j => p[j.id] ?? null); } };
}

test('angels: the lowest free ones, 6 and up by instruments, 2 and up by eye; what it flew in at is none of the stack', () => {
  const { k, jets, angels } = setUp(3, 3);
  assert.deepEqual(angels(), [60, 70, 80]);
  ok(k.type(MARSHAL, jets[1].f, '060'));
  assert.deepEqual(angels(), [70, null, 80]);
  ok(k.type(MARSHAL, jets[0].f, '190'));
  assert.deepEqual(angels(), [70, null, 80]);
  assert.deepEqual(setUp(1, 2).angels(), [20, 30]);
});

test('approaches: by turns in the order they come down, around those given; none by eye', () => {
  const { k, jets, letters } = setUp(3, 3);
  tick(k);
  assert.deepEqual(letters(), ['A', 'B', 'A']);
  ok(k.type(MARSHAL, jets[0].f, '060'));
  ok(k.type(MARSHAL, jets[0].id, 'EAT 05 B'));
  assert.deepEqual(letters(), [null, 'A', 'B'], 'the others come down before it');
  assert.deepEqual(setUp(1, 2).letters(), [null, null]);
});

test('Case III, one press after the other: established, commencing, its approach, and nobody after that', () => {
  const { k, jets: [{ f, id }], next } = setUp(3, 1);
  tick(k); tick(k);
  assert.deepEqual(next(), [null], 'no angels yet');
  ok(k.type(MARSHAL, f, '060'));
  assert.deepEqual(next(), [null], 'no approach time yet');
  ok(k.type(MARSHAL, id, 'EAT 05 B'));
  assert.deepEqual(next(), [{ on: id, word: 'ESTB', isAsked: false }]);
  ok(k.type(MARSHAL, id, 'ESTB'));
  assert.deepEqual(next(), [{ on: id, word: 'COMM', isAsked: false }]);
  ok(k.type(MARSHAL, id, 'COMM'));
  const [{ on, word }] = next();
  assert.deepEqual([on, word], [f, 'CV_APP_B']);
  k.hand(f, 'CV_APP_B');
  if (k.world().flights[f].facts.control.values.holder !== 'CV_APP_B') ok(k.apply({ source: 'world', subjectId: f, fact: 'control', kind: 'move', args: { via: 'CHECK_IN' } }));
  assert.deepEqual(next(), [null]);
});

test('by eye: to the tower once it has its angels; Strike gives one without a place to Marshal', () => {
  const { k, jets: [{ f }], next } = setUp(1, 1);
  assert.deepEqual(next(), [null]);
  ok(k.type(MARSHAL, f, '020'));
  assert.equal(next()[0].word, 'CV_PRIFLY');
  assert.equal(setUp(3, 1, { by: STRIKE }).next()[0].word, 'CV_MARSHAL');
});

test('the landing area prepares itself on the wind for a recovery, not in a turn and not before a launch', () => {
  const area = (k) => k.fact(SHIP, 'landingArea').state;
  const { k } = setUp(1, 0, { startIn: 15 });
  k.setMotion('TURNING'); tick(k);
  assert.equal(area(k), 'CLOSED');
  k.setMotion('STEADY'); tick(k);
  assert.equal(area(k), 'FOUL');
  tick(k);
  assert.equal(area(k), 'FOUL', 'the green is the Air Boss\'s');
  const launch = setUp(1, 0, { kind: 'LAUNCH', startIn: 2 }).k;
  ok(launch.as('CV_BRIDGE', SHIP, 'airPlan', 'add', { kind: 'RECOVERY', startAt: T(14, 18) }));
  tick(launch);
  assert.equal(area(launch), 'CLOSED', 'catapults 3 and 4 launch across it first');
});

test('the lead of a formation is offered to break it up', () => {
  const { k, jets: [a, b] } = setUp(3, 2);
  const offered = () => suggestFor(k.world(), a.f, MARSHAL, [MARSHAL], k.ctx()).map(w => w.text).filter(t => t.startsWith('X FORM'));
  assert.deepEqual(offered(), []);
  ok(k.type(MARSHAL, a.f, 'FORM DAGGER21'));
  assert.deepEqual(offered(), ['X FORM DAGGER21']);
  assert.ok(b);
});

test('one in the air that MARSHAL has and that has not checked in stands in its panel to be', () => {
  const { k, jets } = setUp(3, 1), f = k.fly('CHEVY11', { altFt: 15000 });
  ok(k.asFlight(MARSHAL, f, 'control', 'take'));
  const { id } = Object.values(k.world().shipAircraft).find(a => a.flightId === f);
  assert.deepEqual(toCheckIn(k.world(), SHIP, k.lookups), [id]);
  ok(k.type(MARSHAL, id, 'CKIN 5.5'));
  assert.deepEqual(toCheckIn(k.world(), SHIP, k.lookups), []);
  assert.ok(jets.length === 1);
});
