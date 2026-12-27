// The rows of the lists on the map (src/flight-runtime/lists/list-rows.js), on the invented Centers and fields of the kits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { flyingKit } from './helpers/centers-kit.mjs';
import { arrivalsKit } from './helpers/arrivals-kit.mjs';

const require = createRequire(import.meta.url);
const { createSteadyTimes } = require('../src/flight-runtime/lists/steady-times.js');
const { createListRows } = require('../src/flight-runtime/lists/list-rows.js');

const MINUTE = 60_000;
/** What a controller at `hats` is sent: `{ records, ways }` by id. */
function sentTo(k, controllerId) {
  const { records, ways } = k.flight.wire.snapshotFor({ controllerId });
  const by = (list) => new Map(list.map(x => [x.id, x]));
  return { records: by(records), ways: by(ways) };
}
const west = (over = {}) => ({ pos: 'CTR_WEST', route: ['WESTB', 'MIDAA', 'EASTA'], at: { lat: 35, lon: 29 }, ...over });
const ok = ({ ok: is, refusal }) => assert.ok(is, JSON.stringify(refusal));

test('coming in: to the Center it flies into, with what a list says of it and never where it is', () => {
  const k = flyingKit();
  k.work('mid', 'CTR_MID'); k.work('west', 'CTR_WEST'); k.work('north', 'CTR_NORTH');
  const id = k.fly(west());
  k.run(1);
  const mid = sentTo(k, 'mid');
  assert.equal(mid.records.has(id), false, 'no strip');
  const { enters, exits, lands, departs, strip } = mid.ways.get(id);
  assert.deepEqual([enters.positions, enters.fix, lands, departs], [['CTR_MID'], 'WESTB', null, null]);
  assert.ok(Math.abs(enters.at - k.t.now - 6.1 * MINUTE) < 1.1 * MINUTE);
  assert.deepEqual([exits, enters.at % MINUTE], [null, 0], 'out again beyond reach');
  assert.deepEqual(Object.keys(strip).sort(), ['aircraft', 'beacon', 'bindings', 'callsign', 'facts', 'filed', 'id']);
  assert.equal(strip.facts.control.values.holder, 'CTR_WEST');
  assert.doesNotMatch(JSON.stringify(strip), /"(lat|lon|altFt)"/);

  const its = sentTo(k, 'west').ways.get(id);
  assert.deepEqual([its.enters, its.exits.position, its.exits.at, its.exits.fix, its.strip], [null, 'CTR_MID', enters.at, 'WESTB', null]);
  assert.equal(sentTo(k, 'north').ways.size, 0);
});

test('it goes from one list to the other with control, and says no time while it holds', () => {
  const k = flyingKit();
  k.work('mid', 'CTR_MID'); k.work('west', 'CTR_WEST');
  const id = k.fly(west({ at: { lat: 35, lon: 29.3 } }));
  k.run(1);
  ok(k.type('CTR_WEST', id, 'H WESTB W 10NM NDE'));
  k.run(1);
  assert.equal(sentTo(k, 'mid').ways.get(id).enters.at, null);
  ok(k.type('CTR_WEST', id, 'CTR_MID'));
  k.run(1);
  const offered = sentTo(k, 'mid');
  assert.ok(offered.records.has(id), 'offered: a strip');
  assert.deepEqual([offered.ways.get(id).strip, offered.ways.get(id).enters.positions], [null, ['CTR_MID']]);
  ok(k.answer('CTR_MID', k.offer(id).id, 'grant'));
  ok(k.type('CTR_MID', id, 'CI'));
  k.run(1);
  assert.equal(k.record(id).facts.control.values.holder, 'CTR_MID');
  assert.equal(sentTo(k, 'mid').ways.get(id)?.enters ?? null, null);
  assert.equal(sentTo(k, 'west').ways.get(id), undefined, 'still in the airspace it was sent on from: not coming in');
});

test('several sectors one controller works are one airspace', () => {
  const k = flyingKit({ sectors: true });
  k.work('acc', 'SEC_A', 'SEC_B');
  const id = k.fly({ pos: 'SEC_A', route: ['SECBB', 'SECCC'], at: { lat: 27, lon: 32.5 } });
  k.run(1);
  const { exits } = sentTo(k, 'acc').ways.get(id);
  assert.equal(exits.position, 'SEC_C');
  k.work('acc', 'SEC_A', 'SEC_B', 'SEC_C');
  assert.equal(sentTo(k, 'acc').ways.get(id), undefined, 'nobody after it within reach');
});

test('an arrival: to its approach before it is offered, with its landing; no time out behind its field', async () => {
  const k = arrivalsKit({ perHour: { QQQQ: 2 }, stepS: 5 });
  k.work('app', 'QAP');
  let row = null;
  assert.ok(await k.run(3 * 3600, () => { row = [...sentTo(k, 'app').ways.values()].find(r => r.enters?.at) ?? null; return row !== null; }));
  assert.deepEqual([row.enters.positions, row.lands.field, row.departs, row.exits], [['QAP'], 'QQQQ', null, null]);
  assert.ok(row.lands.at > row.enters.at && row.lands.nm > 0);
  assert.equal(row.strip.facts.clearance.values.destination, 'QQQQ');
});

/** The rows of who releases the departures of FFFF, with one flight there. */
function departing(surface, { requests = {}, destination = 'GGGG', hats = ['APP'], hasStrip = false } = {}) {
  const facts = { surface: { values: { runwayEnd: 'FFFF/05', holdShort: [], afterLanding: false, departedFrom: 'FFFF' }, ...surface }, control: { values: { holder: 'TWR' } }, rules: {},
    clearance: { values: { limit: null, destination } }, vertical: {}, lateral: {} };
  const lookupsFor = () => ({ ownAreas: () => () => false, releaseOwner: (end) => (end === 'FFFF/05' ? 'APP' : null), fieldOf: (e) => e.split('/')[0], towered: () => true, filedPlan: () => null });
  lookupsFor.cover = { coverOf: () => [] };
  const directory = { inboundOf: (p) => (p === 'TWR' ? null : {}), fieldIds: () => ['FFFF', 'GGGG'], endsOfField: (f) => [`${f}/05`] };
  const world = { flights: { f1: { id: 'f1', life: { state: 'ACTIVE' }, bindings: {}, facts } }, requests, places: {} };
  const way = { from: 0, kt: 200, isHolding: false, legs: [], stretches: [], lands: { field: destination, nm: 20 } };
  const rowsOf = createListRows({ wayOf: () => (surface.state === 'AIRBORNE' ? way : null), lookupsFor, directory, filedOf: () => null, clock: { now: () => 0 } });
  return rowsOf(world, hats, () => hasStrip).map(r => r.departs);
}

test('a departure: to who releases it from the taxi on, whether they have a strip or not', () => {
  for (const state of ['TAXIING', 'HOLDING_SHORT', 'LUAW', 'CLEARED_FOR_TAKEOFF']) assert.deepEqual(departing({ state }), ['FFFF'], state);
  assert.deepEqual(departing({ state: 'PARKED' }), []);
  assert.deepEqual(departing({ state: 'PARKED' }, { requests: { r1: { subjectId: 'f1', fact: 'clearance', state: 'OPEN' } } }), ['FFFF'], 'its release is asked for');
  assert.deepEqual(departing({ state: 'TAXIING', values: { runwayEnd: null, holdShort: ['FFFF/05'], afterLanding: true, departedFrom: null } }), [], 'in from a landing');
  assert.deepEqual(departing({ state: 'TAXIING' }, { hats: ['OTHER'] }), []);
  assert.deepEqual(departing({ state: 'TAXIING' }, { hats: ['TWR'] }), [], 'no flight is handed to it by the airspace');
});

test('in the air it stays a departure while the session has to do with it, unless it lands where it left', () => {
  assert.deepEqual(departing({ state: 'AIRBORNE' }, { hasStrip: true }), ['FFFF']);
  assert.deepEqual(departing({ state: 'AIRBORNE' }), []);
  assert.deepEqual(departing({ state: 'AIRBORNE' }, { hasStrip: true, destination: 'FFFF' }), [null]);
});

test('a time stands until the estimate is 45 seconds away from it', () => {
  const clock = { t: 0, now: () => clock.t };
  const steady = createSteadyTimes(clock);
  assert.equal(steady('a', 100_000), 120_000);
  assert.equal(steady('a', 80_000), 120_000);
  assert.equal(steady('a', 164_000), 120_000);
  assert.equal(steady('a', 166_000), 180_000);
  assert.equal(steady('b', 80_000), 60_000);
  clock.t = 61_000; steady('b', 80_000); clock.t = 122_000; steady('b', 80_000);
  assert.equal(steady('a', 140_000), 120_000, 'forgotten when nobody asked for a minute');
});
