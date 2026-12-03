// The carrier wire family acts for the acting Position's carrier (docs/wip/DES-ROLES.md §4.3a, ROLES-PLAN-S5 Task S3):
// the hull is the acting Position's Facility's; a named hull must be that one; the ack's view names its Facility.
// The second carrier's cases (another carrier's hull is FACILITY_MISMATCH) are in efsp-two-carriers.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { withPaths, FACILITIES, BOARD, MUTATION_LOG } from './helpers/with-paths.mjs';
import { crew, carrierAct } from './helpers/efsp-scenario.mjs';

const require = createRequire(import.meta.url);
const { createEfsp } = require('../src/efsp/index.js');

function world() {
  const paths = withPaths('efsp-carrier-wire-facility-', { ...FACILITIES, ...BOARD, ...MUTATION_LOG });
  const efsp = createEfsp({ env: paths.env });
  return { efsp, c: crew(efsp, { CV_PRIFLY: 'CARRIER', CTR: 'CENTER' }) };
}
const ALTIMETER = { kind: 'SetCarrierState', field: 'altimeter', value: 29.92 };

test('no hullId: the op acts on the acting Position\'s carrier, and the ack\'s view names its Facility', () => {
  const { efsp, c } = world();
  const r = carrierAct(efsp, c.CV_PRIFLY, 'CV_PRIFLY', ALTIMETER);
  assert.equal(r.ack.ok, true, JSON.stringify(r.ack));
  assert.equal(r.ack.carrier.hullId, 'CVN-72');
  assert.equal(r.ack.carrier.facilityId, 'CARRIER');
  assert.equal(efsp.carrierStore.state('CVN-72').weather.altimeter.value, 29.92);
});

test('the hull named is the acting Position\'s own: it acts', () => {
  const { efsp, c } = world();
  assert.equal(carrierAct(efsp, c.CV_PRIFLY, 'CV_PRIFLY', ALTIMETER, { hullId: 'CVN-72' }).ack.ok, true);
});

test('an unknown hull is the store\'s NOT_FOUND', () => {
  const { efsp, c } = world();
  const r = carrierAct(efsp, c.CV_PRIFLY, 'CV_PRIFLY', ALTIMETER, { hullId: 'CVN-99' });
  assert.deepEqual([r.ack.ok, r.ack.reason], [false, 'NOT_FOUND']);
});

test('a Position of a Facility with no carrier acts on none: NOT_HOLDING_POSITION, as before', () => {
  const { efsp, c } = world();
  const r = carrierAct(efsp, c.CTR, 'CTR', ALTIMETER);
  assert.deepEqual([r.ack.ok, r.ack.reason], [false, 'NOT_HOLDING_POSITION']);
  const named = carrierAct(efsp, c.CTR, 'CTR', ALTIMETER, { hullId: 'CVN-72' });
  assert.deepEqual([named.ack.ok, named.ack.reason], [false, 'FACILITY_MISMATCH']);
  assert.match(named.ack.detail, /CTR is a Position of CENTER; hull CVN-72 is CARRIER's/);
});

test('a carrier delta names each hull\'s Facility', () => {
  const { efsp, c } = world();
  const r = carrierAct(efsp, c.CV_PRIFLY, 'CV_PRIFLY', ALTIMETER);
  const frames = r.broadcasts.map(b => b.message || b.frame || b).filter(f => f && f.type === 'efsp-carrier-delta');
  assert.equal(frames.length, 1, JSON.stringify(r.broadcasts).slice(0, 300));
  assert.deepEqual(frames[0].carriers.updated.map(v => [v.hullId, v.facilityId]), [['CVN-72', 'CARRIER']]);
});
