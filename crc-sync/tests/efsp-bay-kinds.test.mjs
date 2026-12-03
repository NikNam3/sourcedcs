// What a Bay is for is its view (DES-ROLES §4.3, bay-kinds.js): a component view (final, sfa-freqs) shows a component in
// place of its Strips, so a VFR strip does not go there and ChangeFlightRules moves a Strip out; a coordination Bay is
// found by its view, at most one per Position. (The filed-plan view is gone, DES-V26 §3: efsp-facility-config.test.mjs.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { withPaths, FACILITIES } from './helpers/with-paths.mjs';
import { writeFacility, testfield } from './helpers/fixture-facilities.mjs';
const require = createRequire(import.meta.url);
const kinds = require('../src/efsp/bay-kinds.js');
const { createFacilityConfig, validateConfig } = require('../src/efsp/facility-config.js');
const { Placement } = require('../src/efsp/board/placement.js');

test('bay kinds: final and sfa-freqs are component views; a plain Bay is not', () => {
  assert.equal(kinds.isComponentView({ view: 'final' }), true);
  assert.equal(kinds.isComponentView({ view: 'sfa-freqs' }), true);
  assert.equal(kinds.isComponentView({ bayId: 'x' }), false);
  assert.equal(kinds.isComponentView(null), false);
});

test('a VFR strip may be moved into a plain Bay; not into a component view', () => {
  const bays = { plain: { bayId: 'plain', rackIds: ['main'] }, fin: { bayId: 'fin', rackIds: ['main'], view: 'final' } };
  const placement = new Placement({ rules: { bayDescriptor: (id) => bays[id] || null } });
  const vfr = { stripId: 's1', stripType: 'VFR', state: 'TRACKED' };
  assert.deepEqual(placement.validateBayImpliedTransition(vfr, 'plain', 'main'), { ok: true, impliedState: null });
  assert.equal(placement.validateBayImpliedTransition(vfr, 'fin', 'main').ok, false);
});

test('ChangeFlightRules to VFR keeps a Strip in a plain Bay, and moves one out of a component view', () => {
  const changeFlightRules = require('../src/efsp/board/ops/change-flight-rules.js');
  const bays = { plain: { bayId: 'plain', rackIds: ['main'] }, fin: { bayId: 'fin', rackIds: ['main'], view: 'final' } };
  const ctx = {
    rules: { bayDescriptor: (id) => bays[id] || null },
    placement: { vfrBayFor: () => ({ bayId: 'vfr-bay', rackIds: ['main'] }), placementRack: () => 'main', appendOrderKey: () => 'a0' },
    flightDataStore: { getFlightData: () => null },
    clock: { now: () => 0 }, state: { bump: () => {} },
  };
  const strip = (bayId) => ({ stripId: 's', stripType: 'DEPARTURE', state: 'PROPOSED', bayId, rackId: 'main', flightDataId: 'f', annotations: {}, flags: {} });
  assert.equal(changeFlightRules.apply(ctx, strip('plain'), { to: 'VFR' }, { by: 'c1' }).strip.bayId, 'plain');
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
