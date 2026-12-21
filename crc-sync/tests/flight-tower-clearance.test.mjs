// The tower's clearance on a radar final (V26-PLAN-PAR Task 4 as the human ruled it, Q1; docs/adr/0190; 7110.65
// 5-10-13 a): the final controller obtains a clearance to land, touch-and-go or low approach from the tower by landline
// (the LOA's) and issues it. There is no request in the system: the PAR records the result with LD/TG/LA on its own
// strip (writer rule radarFinal), and the runway checks run as for the tower's own entry (3-3-2, 3-9-4, 3-10-5).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { engineWorld, engineCtx, entry, step, refused, factIs } from './helpers/flight-engine-world.mjs';

const require = createRequire(import.meta.url);
const { newPlace } = require('../src/flight/record.js');
const { evaluateRule } = require('../src/flight/writer-rules.js');
const { reasonText } = require('../src/flight/options-reason.js');

const APPROACH = (type, runwayEnd = 'LTAG/05') => ({ type, runwayEnd, straightIn: false, circling: false, sidestep: false, maintainUntilEstablished: null });
/** f1 airborne on a `type` approach to 05, control held by `holder`. */
const onFinal = (holder = 'PAR', type = 'PA', extra = {}) => engineWorld({
  f1: { control: ['HELD', { holder }], surface: ['AIRBORNE'], lateral: ['APPROACH_CLEARED', { approach: APPROACH(type) }] }, ...extra });
const ld = (world, hat, landingType = 'FULL_STOP', runwayEnd = 'LTAG/05') => entry(world, hat, 'f1', 'surface', 'land', { runwayEnd, landingType });
const C = '5-10-13 a';

test(`${C}: the PAR holding control of a PA arrival records the tower's clearance; no request opens`, () => {
  for (const landingType of ['FULL_STOP', 'TOUCH_AND_GO', 'LOW_APPROACH']) {
    const w = onFinal();
    const { world, item } = step(w, ld(w, 'PAR', landingType), engineCtx());
    factIs(world, 'f1', 'surface', 'CLEARED_TO_LAND', { runwayEnd: 'LTAG/05', landingType });
    assert.deepEqual(Object.keys(world.requests), [], 'no request (Q1: landline, no flow)');
    assert.ok(item);
  }
  // a surveillance approach is a radar approach too (5-10-13 is in section 10, radar approaches)
  const sa = onFinal('PAR', 'SA');
  factIs(step(sa, ld(sa, 'PAR'), engineCtx()).world, 'f1', 'surface', 'CLEARED_TO_LAND');
});

test(`${C}, 3-10-5, 3-3-2: the runway checks run as for the tower's own entry`, () => {
  const luaw = onFinal('PAR', 'PA', { f2: { surface: ['LUAW', { runwayEnd: 'LTAG/23', intersection: null }] } });
  refused(luaw, ld(luaw, 'PAR'), engineCtx(), 'LANDING_CONFLICT');
  const closed = onFinal();
  closed.places['LTAG/05-23'] = newPlace({ id: 'LTAG/05-23', placeKind: 'runway', values: { ends: ['LTAG/05', 'LTAG/23'] }, facts: ['runwayStatus'] });
  closed.places['LTAG/05-23'].facts.runwayStatus.state = 'CLOSED';
  refused(closed, ld(closed, 'PAR'), engineCtx(), 'RUNWAY_NOT_OPEN');
});

test(`${C}: only what 5-10-13 a names, only on the approach's end, only with control, only to a towered field`, () => {
  const w = onFinal();
  for (const t of ['STOP_AND_GO', 'OPTION']) refused(w, ld(w, 'PAR', t), engineCtx(), 'NOT_WRITER');
  refused(w, ld(w, 'PAR', 'FULL_STOP', 'LTAG/23'), engineCtx(), 'NOT_WRITER');
  const ils = onFinal('PAR', 'ILS');
  refused(ils, ld(ils, 'PAR'), engineCtx(), 'NOT_WRITER');
  const apHolds = onFinal('AP');
  refused(apHolds, ld(apHolds, 'PAR'), engineCtx(), 'NOT_WRITER');
  const untowered = onFinal();
  refused(untowered, ld(untowered, 'PAR'), engineCtx({ towered: () => false, runwayOwner: () => null }), 'NOT_WRITER');
});

test('the tower\'s own LD is unchanged: LC clears any arrival to its runway, a PAR one too', () => {
  const w = onFinal();
  factIs(step(w, ld(w, 'LC'), engineCtx()).world, 'f1', 'surface', 'CLEARED_TO_LAND', { landingType: 'FULL_STOP' });
  const sg = onFinal();
  factIs(step(sg, ld(sg, 'LC', 'STOP_AND_GO'), engineCtx()).world, 'f1', 'surface', 'CLEARED_TO_LAND', { landingType: 'STOP_AND_GO' });
});

test('radarFinal answers with a reason the strip can show', () => {
  const w = onFinal('PAR', 'ILS');
  const q = { hat: 'PAR', input: ld(w, 'PAR'), args: { runwayEnd: 'LTAG/05', landingType: 'FULL_STOP' }, subject: w.flights.f1,
    relation: null, world: w, lookups: engineCtx().lookups };
  assert.deepEqual(evaluateRule({ by: 'radarFinal' }, q), { refusal: 'NOT_WRITER', detail: 'not on a radar approach (PA, SA)' });
  assert.equal(reasonText({ refusal: 'NOT_WRITER', by: 'PAR' }, { by: 'radarFinal' }), 'PAR works the radar final');
});
