// DD1801 plans from the SOT (src/efsp/flight-plan-lookup.js, docs/wip/DES-SSOT-P04.md §5.3): the lookup and the list read
// the collection follower's kept answer, never the network.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { createFlightPlanSource, toFlightDataFiledSeed } = await import('../src/efsp/flight-plan-lookup.js');

const AS_OF = '2026-11-30T12:05:00.000Z';
const fakeFollower = (known) => ({ last: () => known });
const OK = (plans, extra = {}) => ({ state: 'OK', value: plans, asOf: AS_OF, ...extra });

function makePlan(overrides = {}) {
  return {
    id: 'plan-1', aircraftId: 'VIPER1', submittedBy: { sub: 'user-sub-1', name: 'Alice' },
    submittedAt: '2026-01-01T00:00:00.000Z',
    route: 'DCT', levelValue: '250',
    depAerodrome: 'LTAG', destAerodrome: 'LTAC', otherInfo: 'DOF/260101',
    aircraftType: 'F16', wtc: 'M',
    fplMessage: '(FPL-VIPER1-IG...)', worldTour: false,
    ...overrides,
  };
}

// ── lookup: CreateStrip's pre-fill ─────────────────────────────────────────

test('lookup finds the plan filed for the callsign, case and spaces ignored as the web did', () => {
  const source = createFlightPlanSource(fakeFollower(OK([makePlan({ id: 'other', aircraftId: 'EAGLE1' }), makePlan()])));
  const result = source.lookup(' viper1 ');
  assert.equal(result.found, true);
  assert.equal(result.plan.id, 'plan-1');
  assert.equal(result.old, undefined, 'a fresh answer is not marked');
  assert.equal(result.asOf, undefined);
});

test('lookup: a callsign not in the answer is not filed', () => {
  const source = createFlightPlanSource(fakeFollower(OK([makePlan()])));
  assert.deepEqual(source.lookup('GHOST1'), { found: false, reason: 'no active flight plan for this callsign' });
});

test('lookup: no OK answer (none yet, NONE, no follower) is "flight plans unavailable"', () => {
  for (const known of [null, { state: 'NONE', reason: 'NOT_CONFIGURED' }, { state: 'OK', value: 'garbage', asOf: AS_OF }]) {
    assert.deepEqual(createFlightPlanSource(fakeFollower(known)).lookup('VIPER1'), { found: false, reason: 'flight plans unavailable' });
  }
  assert.deepEqual(createFlightPlanSource(null).lookup('VIPER1'), { found: false, reason: 'flight plans unavailable' });
});

test('lookup: an old answer still finds the plan, marked old with its asOf', () => {
  const result = createFlightPlanSource(fakeFollower(OK([makePlan()], { old: true }))).lookup('VIPER1');
  assert.equal(result.found, true);
  assert.equal(result.old, true);
  assert.equal(result.asOf, AS_OF);
});

test('lookup: the plan loses submittedBy.sub', () => {
  const result = createFlightPlanSource(fakeFollower(OK([makePlan()]))).lookup('VIPER1');
  assert.deepEqual(result.plan.submittedBy, { name: 'Alice' });
  assert.equal(JSON.stringify(result).includes('user-sub-1'), false);
});

test('lookup: no callsign is not a lookup', () => {
  const source = createFlightPlanSource(fakeFollower(OK([makePlan()])));
  for (const bad of ['', null, undefined, 42]) assert.equal(source.lookup(bad).found, false);
});

// ── list: the ops-filed queue ──────────────────────────────────────────────

test('list maps each plan to a {id, callsign, submittedByName, submittedAt, seed} card, with no sub anywhere', () => {
  const result = createFlightPlanSource(fakeFollower(OK([makePlan({ aircraftType: '' , wtc: '' })]))).list();
  assert.deepEqual(result, {
    ok: true,
    plans: [{
      id: 'plan-1', callsign: 'VIPER1', submittedByName: 'Alice', submittedAt: '2026-01-01T00:00:00.000Z',
      seed: {
        route: 'DCT', requestedAltitude: '250', departureAirport: 'LTAG', destinationAirport: 'LTAC', remarks: 'DOF/260101',
        aircraftType: '', wakeCategory: '', flightPlanDepartureTimeHhmm: '',
      },
    }],
  });
  assert.equal(JSON.stringify(result).includes('user-sub-1'), false);
});

test('list: an old answer is marked old with its asOf', () => {
  const result = createFlightPlanSource(fakeFollower(OK([makePlan()], { old: true }))).list();
  assert.equal(result.ok, true);
  assert.equal(result.old, true);
  assert.equal(result.asOf, AS_OF);
});

test('list: no OK answer is {ok:false, reason:"flight plans unavailable"}', () => {
  assert.deepEqual(createFlightPlanSource(fakeFollower(null)).list(), { ok: false, reason: 'flight plans unavailable' });
  assert.deepEqual(createFlightPlanSource(fakeFollower({ state: 'NONE', reason: 'X' })).list(), { ok: false, reason: 'flight plans unavailable' });
});

test('list drops a plan with no aircraftId, and a plan with no submittedBy maps to a null name', () => {
  const result = createFlightPlanSource(fakeFollower(OK([makePlan({ aircraftId: '' }), makePlan({ id: 2, aircraftId: 'EAGLE1', submittedBy: null })]))).list();
  assert.equal(result.plans.length, 1);
  assert.equal(result.plans[0].callsign, 'EAGLE1');
  assert.equal(result.plans[0].submittedByName, null);
});

// ── toFlightDataFiledSeed — the DD1801 -> flight data `filed` field mapping ─────────────────

test('toFlightDataFiledSeed maps exactly the fields EFSP models, dropping everything DD1801-specific with no equivalent', () => {
  const seed = toFlightDataFiledSeed(makePlan());
  assert.deepEqual(seed, {
    route: 'DCT', requestedAltitude: '250',
    departureAirport: 'LTAG', destinationAirport: 'LTAC',
    remarks: 'DOF/260101',
    aircraftType: 'F16', wakeCategory: 'M',
    flightPlanDepartureTimeHhmm: '',
  });
  assert.equal('fplMessage' in seed, false);
  assert.equal('worldTour' in seed, false);
});

test('toFlightDataFiledSeed: a DD-1801 type name becomes its ICAO designator (S-ARCH-53)', () => {
  assert.equal(toFlightDataFiledSeed(makePlan({ aircraftType: 'F-16C' })).aircraftType, 'F16');
  assert.equal(toFlightDataFiledSeed(makePlan({ aircraftType: 'kc-135r' })).aircraftType, 'K35R');
  assert.equal(toFlightDataFiledSeed(makePlan({ aircraftType: 'B738' })).aircraftType, 'B738');
});

test('toFlightDataFiledSeed never throws on a missing field — falls back to empty string, same as a blank CreateStrip', () => {
  const seed = toFlightDataFiledSeed({});
  assert.deepEqual(seed, {
    route: '', requestedAltitude: '', departureAirport: '', destinationAirport: '', remarks: '',
    aircraftType: '', wakeCategory: '', flightPlanDepartureTimeHhmm: '',
  });
});

test('toFlightDataFiledSeed on null/non-object input returns an empty object, not a throw', () => {
  assert.deepEqual(toFlightDataFiledSeed(null), {});
  assert.deepEqual(toFlightDataFiledSeed(undefined), {});
  assert.deepEqual(toFlightDataFiledSeed('not an object'), {});
});

// ── docs/adr/0073 — item 13's departure time reaches the seed ──────────────

test('toFlightDataFiledSeed carries the DD1801 departure time (depTime) as typed, for the P-time chain', () => {
  assert.equal(toFlightDataFiledSeed({ depTime: '1430' }).flightPlanDepartureTimeHhmm, '1430');
  assert.equal(toFlightDataFiledSeed({ depTime: 'garbage' }).flightPlanDepartureTimeHhmm, 'garbage', 'createFlightData drops it, not the mapping');
});
