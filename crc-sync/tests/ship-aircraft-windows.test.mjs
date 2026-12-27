// What the ship's windows and her Delta do to the jets that wait for them (state page W8, W11, W12, L1, L3; docs/adr/0220).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { shipKit, SHIP } from './helpers/ship-kit.mjs';

const require = createRequire(import.meta.url);
const { shipInputs } = require('../src/flight/ship/due.js');
const { markOf } = require('../src/flight/ship-aircraft/mark.js');
const { shipAircraftOfFlight } = require('../src/flight/ship-aircraft/reads.js');
const { suggestFor } = require('../src/flight/suggest/index.js');

const [BRIDGE, PRIFLY, MARSHAL] = ['CV_BRIDGE', 'CV_PRIFLY', 'CV_MARSHAL'];
const MIN = 60_000;
const T = (h, m) => (h * 60 + m) * MIN;
const ok = (out) => { assert.ok(out.item, JSON.stringify(out)); return out; };
const say = (k, hat, id, ...texts) => texts.forEach(t => ok(k.type(hat, id, t)));
const rec = (k, id) => k.jetNow(id).facts.recovery;
const windowOf = (k, id) => k.fact(SHIP, 'airPlan').values.windows.find(w => w.id === id).state;
const mark = (k, id) => markOf(k.world(), k.jetNow(id));

/** Case III, W1 open 1400 to 1420, W2 planned 1500 to 1520. */
function setUp(n = 3) {
  const k = shipKit({ now: T(14, 0) });
  if (n !== 1) say(k, PRIFLY, SHIP, `CASE ${n}`);
  say(k, BRIDGE, SHIP, 'WIN RECOVERY', 'WIN RECOVERY 1500');
  for (let n = 0; n < 2; n++) for (const i of shipInputs(k.world(), k.lookups, k.now())) ok(k.apply(i));
  assert.deepEqual([windowOf(k, 'W1'), windowOf(k, 'W2')], ['OPEN', 'PLANNED']);
  return k;
}
function waits(k, callsign, eat) {
  const f = k.fly(callsign, { altFt: 9000 });
  ok(k.asFlight(MARSHAL, f, 'control', 'take'));
  ok(k.type(MARSHAL, f, '090'));
  const [{ id }] = shipAircraftOfFlight(k.world(), f);
  say(k, MARSHAL, id, 'CKIN', ...(eat ? [`EAT ${eat}`] : []));
  return id;
}

test('W8: closing with jets waiting asks again, with their number; confirmed it closes', () => {
  const k = setUp();
  const a = waits(k, 'HAWK1', '1410');
  waits(k, 'HAWK2');
  waits(k, 'HAWK3', '1505');
  const no = k.type(PRIFLY, SHIP, 'CLOSE W1');
  assert.deepEqual([no.refusal, no.waiting], ['JETS_WAITING', 2], 'HAWK3 waits for the next one');
  assert.deepEqual([windowOf(k, 'W1'), mark(k, a)], ['OPEN', null]);
  say(k, PRIFLY, SHIP, 'CLOSE W1 CFM');
  assert.deepEqual([windowOf(k, 'W1'), mark(k, a), rec(k, a).values.approachAt], ['DONE', 'TIME_OFF', T(14, 10)], 'the time stands, marked');
  say(k, MARSHAL, a, 'EAT 1507');
  assert.equal(mark(k, a), null);
});

test('W11, W12: so does taking one out; one nobody waits for goes at once', () => {
  const k = setUp();
  const a = waits(k, 'HAWK1', '1505');
  assert.equal(k.type(BRIDGE, SHIP, 'X WIN W2').waiting, 1);
  k.event(SHIP, 'airPlan', 'lock', { window: 'W2' });
  assert.equal(k.type(BRIDGE, SHIP, 'X WIN W2').refusal, 'JETS_WAITING');
  say(k, BRIDGE, SHIP, 'CLOSE W1');
  say(k, BRIDGE, SHIP, 'X WIN W2 CFM');
  assert.deepEqual([windowOf(k, 'W2'), mark(k, a)], ['CANCELLED', 'TIME_OFF']);
  say(k, BRIDGE, SHIP, 'WIN LAUNCH 1600', 'X WIN W3');
});

test('one on its way down does not wait; the world is not asked', () => {
  const k = setUp();
  const a = waits(k, 'HAWK1', '1410');
  say(k, MARSHAL, a, 'COMM');
  say(k, PRIFLY, SHIP, 'CLOSE W1');
  assert.equal(windowOf(k, 'W1'), 'CLOSING');
  waits(k, 'HAWK2', '1505');
  ok(k.event(SHIP, 'airPlan', 'drop', { window: 'W2' }));
});

test('the second click is offered only when somebody waits', () => {
  const k = setUp();
  const offered = () => suggestFor(k.world(), SHIP, PRIFLY, [PRIFLY], k.ctx()).map(s => s.text).filter(t => t.startsWith('CLOSE'));
  assert.deepEqual(offered(), ['CLOSE W1']);
  waits(k, 'HAWK1');
  assert.deepEqual(offered(), ['CLOSE W1 CFM']);
  assert.equal(k.type(PRIFLY, SHIP, 'CLOSE W1 NOW').refusal, 'BAD_ARGS');
  assert.equal(k.as(PRIFLY, SHIP, 'airPlan', 'close', { window: 'W1', confirmed: 1 }).refusal, 'BAD_ARGS');
});

test('L1, L3: a Delta takes the times of all that wait; it ends with the last new one', () => {
  const k = setUp();
  const [a, b] = [waits(k, 'HAWK1', '1410'), waits(k, 'HAWK2', '1412')];
  say(k, MARSHAL, a, 'ESTB');
  say(k, MARSHAL, SHIP, 'DELTA 6');
  assert.deepEqual([rec(k, a).values.approachAt, rec(k, b).values.approachAt, rec(k, a).state, rec(k, a).values.approachCase], [null, null, 'ESTABLISHED', 3]);
  assert.equal(k.type(MARSHAL, a, 'COMM').refusal, 'NO_APPROACH_TIME');
  say(k, MARSHAL, a, 'EAT 1416');
  assert.equal(k.fact(SHIP, 'delta').state, 'DELTA');
  say(k, MARSHAL, b, 'EAT 1418');
  assert.equal(k.fact(SHIP, 'delta').state, 'NONE');
});

test('L3 in Case I: it ends when the last one comes down', () => {
  const k = setUp(1);
  const [a, b] = [waits(k, 'HAWK1'), waits(k, 'HAWK2')];
  say(k, PRIFLY, SHIP, 'DELTA 4');
  say(k, PRIFLY, a, 'COMM');
  assert.equal(k.fact(SHIP, 'delta').state, 'DELTA');
  say(k, PRIFLY, b, 'COMM');
  assert.equal(k.fact(SHIP, 'delta').state, 'NONE');
});

test('L3: it ends too when the last one without a time leaves', () => {
  const drop = (k, id) => ok(k.apply({ source: 'controller', hat: PRIFLY, sessionHats: [PRIFLY], end: { subjectId: id, reason: 'DROPPED' } }));
  const dropAsMarshal = (k, id) => ok(k.apply({ source: 'controller', hat: MARSHAL, sessionHats: [MARSHAL], end: { subjectId: k.jetNow(id).flightId, reason: 'DROPPED' } }));
  for (const goes of [(k, id) => say(k, PRIFLY, id, 'BINGO'), drop, dropAsMarshal]) {
    const k = setUp();
    const [a, b] = [waits(k, 'HAWK1', '1410'), waits(k, 'HAWK2', '1412')];
    say(k, MARSHAL, SHIP, 'DELTA 6');
    say(k, MARSHAL, a, 'EAT 1416');
    goes(k, b);
    assert.equal(k.fact(SHIP, 'delta').state, 'NONE');
  }
});

test('one that has its time leaves: the Delta stands', () => {
  const k = setUp();
  const [a] = [waits(k, 'HAWK1', '1410'), waits(k, 'HAWK2', '1412')];
  say(k, MARSHAL, SHIP, 'DELTA 6');
  say(k, MARSHAL, a, 'EAT 1416');
  say(k, PRIFLY, a, 'BINGO');
  assert.equal(k.fact(SHIP, 'delta').state, 'DELTA');
});
