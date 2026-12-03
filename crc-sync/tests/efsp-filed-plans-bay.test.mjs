// The filed-plan Bay is a view (DES-ROLES §4.3): OPS's `ops-filed` is `view: 'filed-plans'`. No fallback and no receipt
// files a Strip into such a Bay; what a controller may do there is today's (CreateStrip into it, a VFR strip moved there,
// ChangeFlightRules keeps a Strip there); at most one per Position; the snapshot's descriptor carries the view.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { withPaths, FACILITIES } from './helpers/with-paths.mjs';
import { writeFacility, testfield } from './helpers/fixture-facilities.mjs';
const require = createRequire(import.meta.url);
const kinds = require('../src/efsp/bay-kinds.js');
const { createFacilityConfig, validateConfig } = require('../src/efsp/facility-config.js');
const { Placement } = require('../src/efsp/board/placement.js');
const { receiptBayFor } = require('../src/efsp/receipt-bay.js');
const { replicaOnReceipt, COORDINATION_ELIGIBLE_STATES } = require('../src/efsp/authority');
const { ROLES } = require('../src/efsp/authority/roles.js');

const FILED = { bayId: 'tf_ops-filed', rackIds: ['main'], view: 'filed-plans' };
const paths = withPaths('efsp-filed-plans-', FACILITIES);
writeFacility(paths.file('facilities'), testfield({ bays: {
  TF_OPS: [FILED, { bayId: 'tf_ops-coordination', rackIds: ['main'] }],
  TF_CD: [{ bayId: 'tf_cd-bay', rackIds: ['r1'] }], TF_GC: [{ bayId: 'tf_gc-bay', rackIds: ['r1'] }], TF_LC: [{ bayId: 'tf_lc-bay', rackIds: ['r1'] }],
} }));
const facilityConfig = createFacilityConfig({ env: paths.env });

test('bay kinds: filed-plans is no component view; final and sfa-freqs are', () => {
  assert.equal(kinds.isFiledPlans(FILED), true);
  assert.equal(kinds.isFiledPlans({ bayId: 'x' }), false);
  assert.equal(kinds.isComponentView(FILED), false);
  assert.equal(kinds.isComponentView({ view: 'final' }), true);
  assert.equal(kinds.isComponentView({ view: 'sfa-freqs' }), true);
  assert.equal(kinds.isComponentView({ bayId: 'x' }), false);
  assert.equal(kinds.isComponentView(null), false);
});

test('bayForImpliedState\'s fallback skips the filed-plan Bay', () => {
  assert.equal(facilityConfig.bayForImpliedState('TF_OPS', 'TAXI', 'TESTFIELD').bayId, 'tf_ops-coordination');
});

test('bayForNewOwner\'s fallback skips the filed-plan Bay', () => {
  const placement = new Placement({ rules: { baysFor: () => [FILED, { bayId: 'tf_ops-coordination', rackIds: ['main'] }] } });
  assert.equal(placement.bayForNewOwner('TF_OPS', 'TAXI').bayId, 'tf_ops-coordination');
  const only = new Placement({ rules: { baysFor: () => [FILED] } });
  assert.equal(only.bayForNewOwner('TF_OPS', 'TAXI'), null);
});

test('a receipt never settles in a filed-plan Bay, even one that implies the state', () => {
  const senderState = COORDINATION_ELIGIBLE_STATES.ARRIVAL;
  const { state } = replicaOnReceipt(ROLES.AP, 'ARRIVAL', senderState);
  const plain = { bayId: 'b', rackIds: ['main'], impliesState: state };
  assert.equal(receiptBayFor({ bays: [plain], role: ROLES.AP, stripType: 'ARRIVAL', senderState }).bayId, 'b');
  assert.equal(receiptBayFor({ bays: [{ ...plain, view: 'filed-plans' }], role: ROLES.AP, stripType: 'ARRIVAL', senderState }), null);
});

test('a VFR strip may still be moved into the filed-plan Bay; not into a component view', () => {
  const bays = { [FILED.bayId]: FILED, fin: { bayId: 'fin', rackIds: ['main'], view: 'final' } };
  const placement = new Placement({ rules: { bayDescriptor: (id) => bays[id] || null } });
  const vfr = { stripId: 's1', stripType: 'VFR', state: 'TRACKED' };
  assert.deepEqual(placement.validateBayImpliedTransition(vfr, FILED.bayId, 'main'), { ok: true, impliedState: null });
  assert.equal(placement.validateBayImpliedTransition(vfr, 'fin', 'main').ok, false);
});

test('two filed-plan Bays at one Position stop start-up', () => {
  const two = testfield({ bays: { TF_OPS: [FILED, { ...FILED, bayId: 'tf_ops-filed2' }], TF_CD: [{ bayId: 'tf_cd-bay', rackIds: ['r1'] }],
    TF_GC: [{ bayId: 'tf_gc-bay', rackIds: ['r1'] }], TF_LC: [{ bayId: 'tf_lc-bay', rackIds: ['r1'] }] } });
  const r = validateConfig(two);
  assert.equal(r.ok, false);
  assert.match(r.detail, /TF_OPS: at most one Bay has view 'filed-plans', found 2/);
});

test('the shipped OPS descriptor carries the view, in the snapshot\'s Bays', () => {
  const shipped = createFacilityConfig();
  const bay = shipped.getAllBays('INCIRLIK').find(b => b.bayId === 'ops-filed');
  assert.equal(bay.view, 'filed-plans');
  assert.equal(bay.positionId, 'OPS');
});

test('ChangeFlightRules to VFR keeps a Strip in the filed-plan Bay, and moves one out of a component view', () => {
  const changeFlightRules = require('../src/efsp/board/ops/change-flight-rules.js');
  const bays = { [FILED.bayId]: FILED, fin: { bayId: 'fin', rackIds: ['main'], view: 'final' } };
  const ctx = {
    rules: { bayDescriptor: (id) => bays[id] || null },
    placement: { vfrBayFor: () => ({ bayId: 'vfr-bay', rackIds: ['main'] }), placementRack: () => 'main', appendOrderKey: () => 'a0' },
    flightDataStore: { getFlightData: () => null },
    clock: { now: () => 0 }, state: { bump: () => {} },
  };
  const strip = (bayId) => ({ stripId: 's', stripType: 'DEPARTURE', state: 'PROPOSED', bayId, rackId: 'main', flightDataId: 'f', annotations: {}, flags: {} });
  assert.equal(changeFlightRules.apply(ctx, strip(FILED.bayId), { to: 'VFR' }, { by: 'c1' }).strip.bayId, FILED.bayId);
  assert.equal(changeFlightRules.apply(ctx, strip('fin'), { to: 'VFR' }, { by: 'c1' }).strip.bayId, 'vfr-bay');
});

// ── the coordination Bay is a view too (DES-ROLES slice 6, S7) ─────────────────────────────────────────

test('coordination: every shipped -coordination Bay has the view, and coordinationBayFor finds the Bay by it', () => {
  const shipped = createFacilityConfig();
  for (const facilityId of shipped.getFacilityIds()) {
    for (const b of shipped.getAllBays(facilityId)) {
      if (b.bayId.endsWith('-coordination')) assert.equal(b.view, 'coordination', b.bayId);
      if (b.view === 'coordination') assert.equal(shipped.coordinationBayFor(b.positionId, facilityId).bayId, b.bayId);
    }
  }
  assert.equal(kinds.isCoordination({ view: 'coordination' }), true);
  assert.equal(kinds.isCoordination({ bayId: 'x-coordination' }), false, 'the id suffix is a convention, not the rule');
  assert.equal(kinds.isComponentView({ view: 'coordination' }), false);
});

test('coordination: a Bay named -coordination without the view is no Coordination Bay; one with the view under any id is', () => {
  const p = withPaths('efsp-coordination-view-', FACILITIES);
  writeFacility(p.file('facilities'), testfield({ bays: {
    TF_OPS: [{ bayId: 'tf_ops-coordination', rackIds: ['main'] }],
    TF_CD: [{ bayId: 'tf_cd-handoffs', rackIds: ['main'], view: 'coordination' }],
    TF_GC: [{ bayId: 'tf_gc-bay', rackIds: ['r1'] }], TF_LC: [{ bayId: 'tf_lc-bay', rackIds: ['r1'] }],
  } }));
  const fc = createFacilityConfig({ env: p.env });
  assert.equal(fc.coordinationBayFor('TF_OPS', 'TESTFIELD'), null);
  assert.equal(fc.coordinationBayFor('TF_CD', 'TESTFIELD').bayId, 'tf_cd-handoffs');
});

test('coordination: two Coordination Bays at one Position stop start-up (no first pick)', () => {
  const two = testfield({ bays: { TF_OPS: [{ bayId: 'a', rackIds: ['main'], view: 'coordination' }, { bayId: 'b', rackIds: ['main'], view: 'coordination' }],
    TF_CD: [{ bayId: 'tf_cd-bay', rackIds: ['r1'] }], TF_GC: [{ bayId: 'tf_gc-bay', rackIds: ['r1'] }], TF_LC: [{ bayId: 'tf_lc-bay', rackIds: ['r1'] }] } });
  assert.match(validateConfig(two).detail, /TF_OPS: at most one Bay has view 'coordination', found 2/);
});
