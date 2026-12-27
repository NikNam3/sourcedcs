// What the system proposes to MARSHAL and DEPARTURE (src/flight/ship/proposals.js), and since when a jet holds and comes down.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { shipKit, SHIP } from './helpers/ship-kit.mjs';

const require = createRequire(import.meta.url);
const { approachTimes, marshalDmes, popeyeLevels } = require('../src/flight/ship/proposals.js');
const { shipInputs } = require('../src/flight/ship/due.js');

const [PRIFLY, MARSHAL, DEP] = ['CV_PRIFLY', 'CV_MARSHAL', 'CV_DEP'];
const MIN = 60_000, T = (h, m) => (h * 60 + m) * MIN;
const ok = (out) => { assert.ok(out.item, JSON.stringify(out)); return out; };
const tick = (k) => { for (const i of shipInputs(k.world(), k.lookups, k.now())) k.apply(i); };

/** `n`: the Case; jets of hers that MARSHAL has at these levels, checked in. The recovery runs from 1400. */
function setUp(levels, { n = 3 } = {}) {
  const k = shipKit({ now: T(14, 0) });
  if (n !== 1) ok(k.type(PRIFLY, SHIP, `CASE ${n}`));
  ok(k.as('CV_BRIDGE', SHIP, 'airPlan', 'add', { kind: 'RECOVERY' }));
  tick(k); tick(k);
  const ids = levels.map((level, i) => {
    const f = k.fly(`DAGGER${i + 1}1`, { altFt: 9000 });
    ok(k.asFlight(MARSHAL, f, 'control', 'take'));
    ok(k.type(MARSHAL, f, level));
    const id = Object.values(k.world().shipAircraft).find(a => a.flightId === f).id;
    ok(k.type(MARSHAL, id, 'CKIN 5.5'));
    return id;
  });
  return { k, ids, times: () => ids.map(id => { const at = approachTimes(k.world(), SHIP, k.now())[id]; return at === undefined ? null : (at - T(14, 0)) / MIN; }) };
}

test('approach times: the lowest first, a minute apart, never one that is given', () => {
  const { k, ids, times } = setUp(['080', '060', '070']);
  assert.deepEqual(times(), [3, 1, 2]);
  assert.deepEqual(Object.values(marshalDmes(k.world(), SHIP)), [23, 21, 22]);
  ok(k.type(MARSHAL, ids[1], 'EAT 02'));
  assert.deepEqual(times(), [3, null, 1]);
});

test('approach times: after a Delta so much later; none in Case I, none without a recovery', () => {
  const { k, times } = setUp(['060']);
  ok(k.type(MARSHAL, SHIP, 'DELTA 10'));
  assert.deepEqual(times(), [5]); // the ramp at 1410, five minutes to fly
  assert.deepEqual(setUp(['060'], { n: 1 }).times(), [null]);
  assert.deepEqual(approachTimes(shipKit({ now: T(14, 0) }).world(), SHIP, T(14, 0)), {});
});

test('since when it holds and comes down, and when its fuel was said', () => {
  const { k, ids: [id] } = setUp(['060']), values = () => k.jetNow(id).facts.recovery.values;
  assert.deepEqual([values().fuelAt, values().establishedAt], [T(14, 0), null]);
  k.type(MARSHAL, id, 'EAT 06');
  k.at(k.now() + 2 * MIN);
  ok(k.type(MARSHAL, id, 'ESTB'));
  const held = values().establishedAt;
  assert.equal(held, k.now());
  ok(k.type(MARSHAL, id, 'COMM'));
  assert.deepEqual([values().establishedAt, values().commencedAt], [held, k.now()]);
  ok(k.type(MARSHAL, id, 'X COMM'));
  assert.deepEqual([values().establishedAt, values().commencedAt, values().fuelAt], [null, null, T(14, 0)]);
});

test('levels on the way out: the highest free one, for those that said POPEYE', () => {
  const k = shipKit({ now: T(14, 0) });
  const jets = ['11', '21'].map((n) => {
    const f = k.fly(`DAGGER${n}`, { altFt: 9000 });
    ok(k.asFlight(DEP, f, 'control', 'take'));
    const { id } = Object.values(k.world().shipAircraft).find(a => a.flightId === f);
    ok(k.apply({ source: 'world', subjectId: id, fact: 'launch', kind: 'off', args: {} }));
    return { f, id };
  });
  assert.deepEqual(popeyeLevels(k.world(), SHIP), {});
  for (const { id } of jets) ok(k.type(DEP, id, 'POPEYE'));
  assert.deepEqual(popeyeLevels(k.world(), SHIP), { [jets[0].id]: 220, [jets[1].id]: 210 });
  ok(k.type(DEP, jets[1].f, '220'));
  assert.deepEqual(popeyeLevels(k.world(), SHIP), { [jets[0].id]: 210 });
});
