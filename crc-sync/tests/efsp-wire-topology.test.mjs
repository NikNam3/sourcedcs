// The topology and every Position's role on the wire (docs/adr/0172 §4, docs/wip/ROLES-PLAN-S4.md "The wire"): the full
// snapshot carries `facilityTopology` (every Facility in display order, RANGES last with displayOrder null,
// departureHandoff values as lists, every map present), and every `positions` entry carries the role
// facilityConfig.roleOf gives.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { withPaths, FACILITIES, BOARD, MUTATION_LOG } from './helpers/with-paths.mjs';
import { testfield, writeFacility } from './helpers/fixture-facilities.mjs';

const require = createRequire(import.meta.url);
const { createEfsp } = require('../src/efsp/index.js');
const { createFacilityConfig } = require('../src/efsp/facility-config.js');

const fresh = () => withPaths('efsp-wire-topology-', { ...FACILITIES, ...BOARD, ...MUTATION_LOG });

const P = (positionId, role = positionId, receives = []) => ({ positionId, role, receives });
const ALL_THREE = ['DEPARTURE', 'ARRIVAL', 'OVERFLIGHT'];
const CV_RING = (self, others) => [self, others];
const SHIPPED = [
  { facilityId: 'INCIRLIK', displayOrder: 1, derived: false,
    positions: [P('OPS'), P('CD'), P('GC'), P('LC', 'LC', ['ARRIVAL']), P('AP', 'AP', ALL_THREE), P('PAR')], // LC: its arrivals Bay holds CTR's ARRIVAL (ruling 2026-12-03); no arrivalFrom offers it here
    departureHandoff: { AP: ['CTR'] }, arrivalFrom: { AP: ['CTR'] }, tofiPartners: {},
    consolidation: { CD: ['GC', 'LC', 'AP'], GC: ['LC', 'AP'], LC: ['AP'], PAR: ['AP'] }, receivers: {}, approachButtons: {} },
  { facilityId: 'CENTER', displayOrder: 2, derived: false, positions: [P('CTR', 'CTR', ALL_THREE)],
    departureHandoff: {}, arrivalFrom: { CTR: ['AP'] }, tofiPartners: { CTR: ['TAC_C2', 'GCI'] }, consolidation: {}, receivers: {}, approachButtons: {} },
  { facilityId: 'TACTICAL', displayOrder: 3, derived: false, positions: [P('TAC_C2'), P('AIC'), P('GCI'), P('JTAC')],
    departureHandoff: {}, arrivalFrom: {}, tofiPartners: { TAC_C2: ['CTR'], GCI: ['CTR'] }, consolidation: {}, receivers: {}, approachButtons: {} },
  { facilityId: 'CARRIER', displayOrder: 4, derived: false,
    positions: [P('CV_MARSHAL', 'CV_MARSHAL', ['ARRIVAL']), P('CV_PRIFLY'), P('CV_APP1', 'CV_APP'), P('CV_APP2', 'CV_APP'), P('CV_DEP')],
    departureHandoff: {}, arrivalFrom: { CV_MARSHAL: ['CTR', 'AP'] }, tofiPartners: {},
    consolidation: Object.fromEntries([
      CV_RING('CV_APP1', ['CV_MARSHAL', 'CV_APP2', 'CV_DEP', 'CV_PRIFLY']),
      CV_RING('CV_APP2', ['CV_MARSHAL', 'CV_APP1', 'CV_DEP', 'CV_PRIFLY']),
      CV_RING('CV_PRIFLY', ['CV_MARSHAL', 'CV_APP1', 'CV_APP2', 'CV_DEP']),
      CV_RING('CV_MARSHAL', ['CV_APP1', 'CV_APP2', 'CV_DEP', 'CV_PRIFLY']),
      CV_RING('CV_DEP', ['CV_MARSHAL', 'CV_APP1', 'CV_APP2', 'CV_PRIFLY']),
    ]),
    receivers: { CV_MARSHAL: { CV_APP: { alternate: ['CV_APP1', 'CV_APP2'] } } }, approachButtons: { CV_APP1: 15, CV_APP2: 17 } },
];

test('the snapshot carries the shipped facilityTopology, RANGES last with displayOrder null', () => {
  const efsp = createEfsp({ env: fresh().env });
  const topology = efsp.snapshotFor().facilityTopology;
  assert.ok(Array.isArray(topology), 'facilityTopology is on the snapshot');
  assert.deepEqual(topology.slice(0, 4), SHIPPED);
  const ranges = topology[4];
  assert.equal(topology.length, 5);
  assert.equal(ranges.facilityId, 'RANGES');
  assert.equal(ranges.displayOrder, null);
  assert.equal(ranges.derived, true);
  for (const p of ranges.positions) assert.equal(p.role, 'RANGE', p.positionId);
  for (const key of ['departureHandoff', 'arrivalFrom', 'tofiPartners', 'consolidation', 'receivers', 'approachButtons']) assert.deepEqual(ranges[key], {}, key);
});

test('every positions entry of the snapshot carries the role facilityConfig.roleOf gives', () => {
  const efsp = createEfsp({ env: fresh().env });
  const { positions } = efsp.snapshotFor();
  assert.ok(positions.length > 0);
  for (const p of positions) assert.equal(p.role, efsp.facilityConfig.roleOf(p.positionId), p.positionId);
  assert.equal(positions.find(p => p.positionId === 'CV_APP2').role, 'CV_APP');
});

test('every positions entry of a board delta carries its role', () => {
  const efsp = createEfsp({ env: fresh().env });
  const session = { controllerId: 'c1', who: 'Alice' };
  const result = efsp.handleMessage(session, { type: 'efsp-set-positions', facilityId: 'CARRIER', signedOn: ['CV_APP1'] });
  assert.equal(result.ack.ok !== false, true);
  const frames = JSON.stringify(result.broadcasts);
  const deltas = [];
  JSON.parse(frames, (k, v) => { if (v && v.type === 'efsp-board-delta') deltas.push(v); return v; });
  const entries = deltas.flatMap(d => (d.positions && d.positions.updated) || []);
  assert.ok(entries.length > 0, 'the sign-on sends the Positions');
  for (const p of entries) assert.equal(p.role, efsp.facilityConfig.roleOf(p.positionId), p.positionId);
});

test('a facility file added to the directory appears in facilityTopology after load({ reload: true })', () => {
  const paths = fresh();
  const facilityConfig = createFacilityConfig({ env: paths.env });
  facilityConfig.load();
  writeFacility(paths.file('facilities'), testfield({ arrivalFrom: { TF_LC: ['CTR'] }, departureHandoff: { TF_LC: 'CTR' } }));
  facilityConfig.load({ reload: true });
  const efsp = createEfsp({ env: paths.env, facilityConfig });
  const topology = efsp.snapshotFor().facilityTopology;
  assert.deepEqual(topology.map(f => f.facilityId), ['INCIRLIK', 'CENTER', 'TACTICAL', 'CARRIER', 'TESTFIELD', 'RANGES']);
  const tf = topology[4];
  assert.equal(tf.displayOrder, 5);
  assert.deepEqual(tf.positions, [P('TF_OPS', 'OPS'), P('TF_CD', 'CD'), P('TF_GC', 'GC'), P('TF_LC', 'LC')]);
  assert.deepEqual(tf.departureHandoff, { TF_LC: ['CTR'] });
  assert.deepEqual(tf.arrivalFrom, { TF_LC: ['CTR'] });
  assert.deepEqual(tf.tofiPartners, {});
});

// ROLES-PLAN-S4 Task S7 part 2 (ruling 2a: the client takes the topology from the wire only): every positions entry of
// facilityTopology says which strip types the Position can take as a HANDOFF receipt (receipt-bay.js, the rule
// handoffTargets uses), in the authority's strip-type order.
test('S7: every facilityTopology positions entry carries receives; CV_MARSHAL takes an ARRIVAL, not an OVERFLIGHT; CTR an OVERFLIGHT', () => {
  const efsp = createEfsp({ env: fresh().env });
  const topology = efsp.snapshotFor().facilityTopology;
  const order = require('../src/efsp/authority').stripTypeNames();
  for (const f of topology) {
    for (const p of f.positions) {
      assert.ok(Array.isArray(p.receives), `${f.facilityId}/${p.positionId} has receives`);
      assert.deepEqual(p.receives, [...p.receives].sort((a, b) => order.indexOf(a) - order.indexOf(b)), `${p.positionId}: strip-type order`);
    }
  }
  const at = (positionId) => topology.flatMap(f => f.positions).filter(p => p.positionId === positionId);
  assert.equal(at('CV_MARSHAL').length, 1);
  assert.ok(at('CV_MARSHAL')[0].receives.includes('ARRIVAL'), JSON.stringify(at('CV_MARSHAL')[0]));
  assert.ok(!at('CV_MARSHAL')[0].receives.includes('OVERFLIGHT'), JSON.stringify(at('CV_MARSHAL')[0]));
  assert.ok(at('CTR')[0].receives.includes('OVERFLIGHT'), JSON.stringify(at('CTR')[0]));
});

// The server's own rule and the wire agree (ROLES-PLAN-S4 INT item 5): for every shipped acting Position and every strip
// type with a direction, facility-rules.js's handoffTargets is the topology's targets for that direction, filtered by
// the wire's `receives`, so a client that filters by `receives` offers exactly what the server accepts.
test('handoffTargets is the topology targets filtered by the wire\'s receives, for every shipped Position and directed strip type', () => {
  const { buildFacilityRules } = require('../src/efsp/facility-rules.js');
  const authority = require('../src/efsp/authority');
  const facilityConfig = createFacilityConfig({ env: fresh().env });
  const wire = facilityConfig.topology.wireTopology();
  const receives = new Map(wire.flatMap(f => f.positions.map(p => [p.positionId, p.receives])));
  const directed = authority.stripTypeNames().filter(t => authority.handoffDirectionOf(t));
  assert.deepEqual(directed, ['DEPARTURE', 'ARRIVAL', 'OVERFLIGHT']);
  let offered = 0;
  for (const facilityId of facilityConfig.getFacilityIds()) {
    const rules = buildFacilityRules({ facilityId, facilityConfig, facilities: new Map(), stores: {} });
    for (const acting of facilityConfig.getPositionSet(facilityId)) {
      for (const stripType of directed) {
        const want = facilityConfig.topology.handoffTargetsFor(acting, authority.handoffDirectionOf(stripType))
          .filter(t => receives.get(t.positionId).includes(stripType));
        const got = rules.handoffTargets(acting, stripType);
        offered += got.length;
        assert.deepEqual(got, want, `${acting} ${stripType}`);
      }
    }
  }
  assert.ok(offered >= 5, `${offered} targets offered`);
});

// The unit tests' rules (helpers/full-rules.mjs) hand off with production's rule, receipt filter included.
test('full-rules.mjs handoffTargets is production\'s: CTR\'s OVERFLIGHT goes to AP, not the Marshal; its ARRIVAL to both', async () => {
  const { fullRules } = await import('./helpers/full-rules.mjs');
  const ids = (stripType) => fullRules().handoffTargets('CTR', stripType).map(t => t.positionId);
  assert.deepEqual(ids('OVERFLIGHT'), ['AP']);
  assert.deepEqual(ids('ARRIVAL'), ['AP', 'CV_MARSHAL']);
});
