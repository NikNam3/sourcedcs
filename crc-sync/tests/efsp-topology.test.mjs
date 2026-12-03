// The topology keys of the facility files (docs/wip/DES-ROLES.md §4.2, §4.2a; docs/adr/0172 §4): departureHandoff,
// arrivalFrom and tofiPartners name Positions of another Facility, consolidation may name any Facility's; checked
// across the files at start-up (facility-schema-topology.js), read through facilityConfig.topology (topology.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { withPaths, FACILITIES } from './helpers/with-paths.mjs';
import { testfield, generatedFacilities, writeFacility } from './helpers/fixture-facilities.mjs';

const require = createRequire(import.meta.url);
const { createFacilityConfig } = require('../src/efsp/facility-config.js');

const at = (facilityId, positionId) => ({ facilityId, positionId });

/** A facility directory holding `configs`; returns its paths. */
function dirWith(...configs) {
  const paths = withPaths('efsp-topology-', FACILITIES);
  for (const c of configs) writeFacility(paths.file('facilities'), c);
  return paths;
}
const loadWith = (...configs) => createFacilityConfig({ env: dirWith(...configs).env });

const shipped = loadWith();
const topology = shipped.topology;

test('shipped: departure and arrival targets', () => {
  assert.deepEqual(topology.handoffTargetsFor('AP', 'DEPARTURE'), [at('CENTER', 'CTR')]);
  assert.deepEqual(topology.handoffTargetsFor('CTR', 'ARRIVAL'), [at('INCIRLIK', 'AP'), at('CARRIER', 'CV_MARSHAL')]);
  assert.deepEqual(topology.handoffTargetsFor('AP', 'ARRIVAL'), [at('CENTER', 'CTR'), at('CARRIER', 'CV_MARSHAL')]);
  assert.deepEqual(topology.handoffTargetsFor('AP', 'BOTH'), [at('CENTER', 'CTR'), at('CARRIER', 'CV_MARSHAL')]);
  assert.deepEqual(topology.handoffTargetsFor('LC', 'DEPARTURE'), []);
  assert.deepEqual(topology.handoffTargetsFor('CTR', 'DEPARTURE'), []);
  assert.deepEqual(topology.handoffTargetsFor('NOPE', 'BOTH'), []);
});

test('shipped: TOFI partners and hat candidates', () => {
  assert.deepEqual(topology.tofiPartnersOf('CTR'), [at('TACTICAL', 'TAC_C2'), at('TACTICAL', 'GCI')]);
  assert.deepEqual(topology.tofiPartnersOf('GCI'), [at('CENTER', 'CTR')]);
  assert.deepEqual(topology.tofiPartnersOf('AIC'), []);
  assert.deepEqual(topology.hatCandidatesOf('CD'), ['GC', 'LC', 'AP']);
  assert.deepEqual(topology.hatCandidatesOf('CTR'), []);
});

test('the answers are copies: changing one changes nothing', () => {
  topology.handoffTargetsFor('AP', 'DEPARTURE').push(at('X', 'Y'));
  topology.hatCandidatesOf('CD').push('X');
  assert.deepEqual(topology.handoffTargetsFor('AP', 'DEPARTURE'), [at('CENTER', 'CTR')]);
  assert.deepEqual(topology.hatCandidatesOf('CD'), ['GC', 'LC', 'AP']);
});

test('an unknown direction is a programming error', () => {
  assert.throws(() => topology.handoffTargetsFor('AP', 'SIDEWAYS'), /direction/);
});

test('wireTopology: every Facility in display order, RANGES last, departureHandoff as lists', () => {
  const wire = topology.wireTopology();
  assert.deepEqual(wire.map(f => f.facilityId), ['INCIRLIK', 'CENTER', 'TACTICAL', 'CARRIER', 'RANGES']);
  const incirlik = wire[0];
  assert.equal(incirlik.displayOrder, 1);
  assert.deepEqual(incirlik.positions[0], { positionId: 'OPS', role: 'OPS', receives: [] });
  assert.deepEqual(incirlik.departureHandoff, { AP: ['CTR'] });
  assert.deepEqual(incirlik.arrivalFrom, { AP: ['CTR'] });
  assert.deepEqual(incirlik.tofiPartners, {});
  assert.deepEqual(incirlik.consolidation.CD, ['GC', 'LC', 'AP']);
  assert.deepEqual(incirlik.receivers, {});
  assert.deepEqual(wire[3].receivers, { CV_MARSHAL: { CV_APP: { alternate: ['CV_APP1', 'CV_APP2'] } } });
  const ranges = wire[4];
  assert.equal(ranges.displayOrder, null);
  // The derived Facility is marked (DES-ROLES §4.3): a property, not an id the client compares.
  assert.deepEqual(wire.map(f => f.derived), [false, false, false, false, true]);
  for (const key of ['departureHandoff', 'arrivalFrom', 'tofiPartners', 'consolidation', 'receivers']) assert.deepEqual(ranges[key], {}, key);
});

const refuses = (config, pattern) => assert.throws(() => loadWith(config), pattern);

test('a Position of the same Facility stops start-up', () => {
  refuses(testfield({ arrivalFrom: { TF_LC: ['TF_GC'] } }),
    /efsp-facility-testfield\.json: arrivalFrom\.TF_LC names TF_GC, a Position of the same Facility/);
  refuses(testfield({ departureHandoff: { TF_LC: 'TF_GC' } }),
    /efsp-facility-testfield\.json: departureHandoff\.TF_LC names TF_GC, a Position of the same Facility/);
  refuses(testfield({ tofiPartners: { TF_LC: ['TF_GC'] } }),
    /efsp-facility-testfield\.json: tofiPartners\.TF_LC names TF_GC, a Position of the same Facility/);
});

test('an id no Facility has stops start-up', () => {
  refuses(testfield({ departureHandoff: { TF_LC: 'NOPE' } }),
    /efsp-facility-testfield\.json: departureHandoff\.TF_LC names NOPE, which no Facility has/);
  refuses(testfield({ consolidation: { TF_LC: ['NOPE'] } }),
    /efsp-facility-testfield\.json: consolidation\.TF_LC names NOPE, which no Facility has/);
});

test('a RANGE Position stops start-up', () => {
  const paths = dirWith(testfield());
  const fc = createFacilityConfig({ env: paths.env });
  fc.setRangePositionIds(['RANGE_X']);
  writeFacility(paths.file('facilities'), testfield({ arrivalFrom: { TF_LC: ['RANGE_X'] } }));
  assert.throws(() => fc.load({ reload: true }), /efsp-facility-testfield\.json: arrivalFrom\.TF_LC names RANGE_X, a range Position/);
});

test('a key that is not a Position of the file stops start-up', () => {
  refuses(testfield({ tofiPartners: { CTR: ['TAC_C2'] } }),
    /efsp-facility-testfield\.json: tofiPartners names CTR, which is not a Position of this file/);
  refuses(testfield({ departureHandoff: { LC: 'CTR' } }),
    /efsp-facility-testfield\.json: departureHandoff names LC, which is not a Position of this file/);
});

test('an id named twice in one list stops start-up', () => {
  refuses(testfield({ departureHandoff: { TF_LC: ['CTR', 'CTR'] } }), /efsp-facility-testfield\.json: departureHandoff\.TF_LC names CTR twice/);
  refuses(testfield({ arrivalFrom: { TF_LC: ['CTR', 'CTR'] } }), /efsp-facility-testfield\.json: arrivalFrom\.TF_LC names CTR twice/);
});

test('tofiPartners pairing two roles TOFI_COUNTERPARTS does not pair stops start-up', () => {
  const base = testfield();
  const withCtr = testfield({
    positions: [...base.positions, 'TF_CTR'],
    positionClasses: { ...base.positionClasses, TF_CTR: 'CIVIL_ATC' },
    positionRoles: { ...base.positionRoles, TF_CTR: 'CTR' },
    positionLetters: { ...base.positionLetters, TF_CTR: 'C' },
    positionRadars: { ...base.positionRadars, TF_CTR: [] },
    bays: { ...base.bays, TF_CTR: [{ bayId: 'tf_ctr-bay', rackIds: ['r1'] }] },
    tofiPartners: { TF_CTR: ['AIC'] },
  });
  refuses(withCtr, /efsp-facility-testfield\.json: tofiPartners\.TF_CTR names AIC: CTR and AIC are not TOFI counterparts/);
  withCtr.tofiPartners = { TF_CTR: ['GCI'] };
  assert.deepEqual(loadWith(withCtr).topology.tofiPartnersOf('TF_CTR'), [at('TACTICAL', 'GCI')]);
});

test('a malformed value is refused by the per-file check', () => {
  refuses(testfield({ arrivalFrom: { TF_LC: 'CTR' } }), /arrivalFrom\.TF_LC must be a non-empty list of Position ids/);
  refuses(testfield({ arrivalFrom: { TF_LC: [] } }), /arrivalFrom\.TF_LC must be a non-empty list of Position ids/);
  refuses(testfield({ departureHandoff: [] }), /departureHandoff must be an object/);
});

test('departureHandoff as a string is a one-item list', () => {
  const fc = loadWith(testfield({ departureHandoff: { TF_LC: 'CTR' } }));
  assert.deepEqual(fc.topology.handoffTargetsFor('TF_LC', 'DEPARTURE'), [at('CENTER', 'CTR')]);
});

test('consolidation may name another Facility (a cross-Facility hat), never the Position itself', () => {
  const fc = loadWith(testfield({ consolidation: { TF_LC: ['CTR'] } }));
  assert.deepEqual(fc.topology.hatCandidatesOf('TF_LC'), ['CTR']);
  refuses(testfield({ consolidation: { TF_LC: ['TF_LC'] } }), /consolidation\.TF_LC names itself/);
});

test('setFacilityConfig refuses a topology the next start-up would refuse, and rebuilds the topology', () => {
  const paths = dirWith(testfield());
  const fc = createFacilityConfig({ env: paths.env });
  const bad = fc.setFacilityConfig(testfield({ arrivalFrom: { TF_LC: ['TF_GC'] } }), 'TESTFIELD');
  assert.equal(bad.ok, false);
  assert.match(bad.detail, /arrivalFrom\.TF_LC names TF_GC, a Position of the same Facility/);
  assert.deepEqual(fc.topology.handoffTargetsFor('CTR', 'ARRIVAL'), [at('INCIRLIK', 'AP'), at('CARRIER', 'CV_MARSHAL')]);
  assert.equal(fc.setFacilityConfig(testfield({ arrivalFrom: { TF_LC: ['CTR'] } }), 'TESTFIELD'), true);
  assert.deepEqual(fc.topology.handoffTargetsFor('CTR', 'ARRIVAL'), [at('INCIRLIK', 'AP'), at('CARRIER', 'CV_MARSHAL'), at('TESTFIELD', 'TF_LC')]);
});

test('ten or more generated Facilities, each handing departures to CTR, load and target CTR', () => {
  const N = 12;
  const generated = generatedFacilities(N).map((f, k) => ({ ...f, departureHandoff: { [`G${k + 1}_LC`]: 'CTR' }, arrivalFrom: { [`G${k + 1}_LC`]: ['CTR'] } }));
  const fc = loadWith(...generated);
  for (let i = 1; i <= N; i++) assert.deepEqual(fc.topology.handoffTargetsFor(`G${i}_LC`, 'DEPARTURE'), [at('CENTER', 'CTR')], `G${i}_LC`);
  const arrivals = fc.topology.handoffTargetsFor('CTR', 'ARRIVAL');
  assert.deepEqual(arrivals.slice(0, 2), [at('INCIRLIK', 'AP'), at('CARRIER', 'CV_MARSHAL')]);
  assert.deepEqual(arrivals.slice(2), Array.from({ length: N }, (_, k) => at(`GEN${k + 1}`, `G${k + 1}_LC`)));
  assert.equal(fc.topology.wireTopology().length, 4 + N + 1);
});

test('BOTH names a Position once when departureHandoff and arrivalFrom both lead to it', () => {
  const [gen] = generatedFacilities(1);
  const fc = loadWith(testfield({ departureHandoff: { TF_LC: 'G1_LC' } }), { ...gen, arrivalFrom: { G1_LC: ['TF_LC'] } });
  assert.deepEqual(fc.topology.handoffTargetsFor('TF_LC', 'DEPARTURE'), [at('GEN1', 'G1_LC')]);
  assert.deepEqual(fc.topology.handoffTargetsFor('TF_LC', 'ARRIVAL'), [at('GEN1', 'G1_LC')]);
  assert.deepEqual(fc.topology.handoffTargetsFor('TF_LC', 'BOTH'), [at('GEN1', 'G1_LC')]);
});
