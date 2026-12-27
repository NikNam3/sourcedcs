// The facility directory (STATE-MODEL-PLAN-S2 Task 3): every question the machines and the runtime ask the facility
// files, answered from the loaded files only. Unknown -> null, [] or false, never a guess.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createDirectory } = require('../src/facility/directory.js');
const { loadFacilities } = require('../src/facility/load.js');
const { MAPS_OF } = require('../src/facility/position-maps.js');
const { ROLE_NAMES } = require('../src/facility/roles.js');
const { wireTopology } = require('../src/facility/wire-topology.js');
const { ROLES } = require('../src/facility/roles.js');

const FIXTURES = path.join(import.meta.dirname, 'fixtures/facility-s2');
const read = (name) => JSON.parse(fs.readFileSync(path.join(FIXTURES, `efsp-facility-${name}.json`), 'utf8'));
const facility = (name) => { const config = read(name); return { id: config.facility, config }; };
const INCIRLIK = createDirectory([facility('incirlik')]);
const ALL = createDirectory([facility('konya'), facility('center'), facility('incirlik')]);

test('Positions, roles and Facilities', () => {
  const d = INCIRLIK;
  assert.deepEqual(d.facilityIds(), ['INCIRLIK']);
  assert.equal(d.facilityOf('LC'), 'INCIRLIK');
  assert.equal(d.facilityOf('CTR'), null);
  assert.equal(d.isPosition('PAR'), true);
  assert.equal(d.isPosition('CTR'), false);
  assert.equal(d.isPosition(undefined), false);
  assert.equal(d.roleOf('AP'), ROLES.AP);
  assert.equal(d.roleOf('X'), null);
  assert.deepEqual(d.positionsWithRole(ROLES.GC), ['GC']);
  assert.deepEqual(d.positionsWithRole(ROLES.GC, 'INCIRLIK'), ['GC']);
  assert.deepEqual(d.positionsWithRole(ROLES.GC, 'CENTER'), []);
  assert.deepEqual(d.positionsWithRole(ROLES.CTR), []);
  assert.deepEqual(d.positionsOf('INCIRLIK'), ['OPS', 'CD', 'GC', 'LC', 'AP', 'PAR']);
  assert.deepEqual(d.positionsOf('X'), []);
});

test('sections, create and consolidation', () => {
  const d = INCIRLIK;
  assert.deepEqual(d.sectionsOf('LC'), [{ outbound: { groupBy: 'runwayEnd' } }, 'inbound']);
  assert.deepEqual(d.sectionsOf('X'), []);
  assert.deepEqual([d.sectionsOf('OPS'), d.mayCreate('OPS'), d.transfersFrom('OPS')], [[], false, []], 'it works no strips');
  assert.equal(d.mayCreate('CD'), true);
  assert.equal(d.mayCreate('GC'), false);
  assert.equal(d.mayCreate('X'), false);
  assert.deepEqual([d.mayFile('OPS'), d.mayFile('CD'), d.mayFile('X')], [true, false, false], 'OPS files plans (DES-STEREO §5)');
  assert.deepEqual(d.consolidationOf('CD'), ['GC', 'LC', 'AP']);
  assert.deepEqual(d.consolidationOf('AP'), []);
  assert.deepEqual(d.consolidationOf('X'), []);
});

test('transfers and the halves between Facilities', () => {
  const d = INCIRLIK;
  assert.deepEqual(d.transfersFrom('CD'), [{ from: 'CD', to: 'GC', flow: 'outbound' }]);
  assert.deepEqual(d.transfersFrom('AP').map(r => [r.to, r.when ?? null]), [['LC', null], ['LC', 'SFA'], ['PAR', null]]);
  assert.deepEqual(d.transfersFrom('X'), []);
  const r = d.transfersFrom('CD');
  r[0].to = 'mutated';
  assert.equal(d.transfersFrom('CD')[0].to, 'GC', 'an answer is a copy');
  assert.deepEqual(d.outboundOf('AP'), { released: true, frequency: 'contact' });
  assert.equal(d.outboundOf('LC'), null);
  assert.deepEqual(d.inboundOf('AP'), { controlAt: 'CHECK_IN' });
  assert.equal(d.inboundOf('X'), null);
});

test('fields, runway ends and their owners', () => {
  const d = INCIRLIK;
  assert.deepEqual(d.fieldIds(), ['LTAG']);
  assert.equal(d.fieldOf('LTAG/05'), 'LTAG');
  assert.equal(d.fieldOf('LTAG/06'), null);
  assert.equal(d.fieldOf('05'), null);
  assert.deepEqual(d.runwayEnds('LTAG/23'), ['LTAG/05', 'LTAG/23']);
  assert.deepEqual(d.runwayEnds('LTAG/06'), []);
  assert.deepEqual(d.fieldsOf('PAR'), ['LTAG']);
  assert.deepEqual(d.fieldsOf('X'), []);
  assert.equal(d.towered('LTAG'), true);
  assert.equal(d.towered('LTAN'), null);
  assert.equal(d.runwayOwner('LTAG'), 'LC');
  assert.equal(d.runwayOwner('X'), null);
  assert.equal(d.movementAreaOwner('LTAG'), 'GC');
  assert.equal(d.movementAreaOwner('X'), null);
  assert.equal(d.releaseOwner('LTAG/05'), 'AP');
  assert.equal(d.releaseOwner('LTAG/23'), 'AP');
  assert.equal(d.releaseOwner('LTAG/06'), null);
  assert.deepEqual(d.luawRules('LTAG/05'), { nightIntersections: [], notVisible: [], departurePointVisible: true });
  assert.equal(d.luawRules('X/05'), null);
  assert.deepEqual(d.endGeometry('LTAG/23'), { threshold: { lat: 37.01027, lon: 35.43963 }, headingTrue: 232.7, fafNm: null });
  assert.equal(d.endGeometry('LTAG/06'), null);
  // V26-PLAN-4A: no calm-wind end named, the hourly observation
  assert.equal(d.calmWindEnd('LTAG'), null);
  assert.equal(d.atisObservationMin('LTAG'), 60);
  assert.equal(d.atisObservationMin('X'), null);
});

test('a field names its calm-wind end and its ATIS observation interval (V26-PLAN-4A)', () => {
  const config = read('incirlik');
  Object.assign(config.fields.LTAG, { calmWindEnd: '23', atisObservationMin: 30 });
  const d = createDirectory([{ config }]);
  assert.equal(d.calmWindEnd('LTAG'), 'LTAG/23');
  assert.equal(d.atisObservationMin('LTAG'), 30);
});

test('an untowered field has no owners, no release owner and no LUAW rules (Q17)', () => {
  const config = read('incirlik');
  config.fields.LTAG.towered = false;
  delete config.fields.LTAG.surface;
  for (const end of Object.values(config.fields.LTAG.runways[0].ends)) delete end.luaw;
  const d = createDirectory([{ id: 'INCIRLIK', config }]);
  assert.equal(d.towered('LTAG'), false);
  assert.equal(d.runwayOwner('LTAG'), null);
  assert.equal(d.movementAreaOwner('LTAG'), null);
  assert.equal(d.releaseOwner('LTAG/05'), null);
  assert.equal(d.luawRules('LTAG/05'), null);
  assert.deepEqual(d.endGeometry('LTAG/05').headingTrue, 52.7);
  assert.deepEqual(d.planFieldsOf('INCIRLIK'), [], 'an untowered field receives no plans by default');
});

test('plan fields: the file\'s list, else every towered field (Q21)', () => {
  assert.deepEqual(ALL.planFieldsOf('INCIRLIK'), ['LTAG']);
  assert.deepEqual(ALL.planFieldsOf('KONYA'), ['LTAN', 'LTAZ']);
  assert.deepEqual(ALL.planFieldsOf('CENTER'), ['*']);
  assert.deepEqual(ALL.planFieldsOf('X'), []);
});

test('kept keys answer as today\'s modules read them', () => {
  const kept = INCIRLIK.kept('INCIRLIK');
  assert.equal(kept.facility, 'INCIRLIK');
  assert.equal(kept.displayOrder, 1);
  assert.deepEqual(kept.positions, ['OPS', 'CD', 'GC', 'LC', 'AP', 'PAR']);
  assert.deepEqual(kept.positionRoles.LC, ROLES.LC);
  assert.equal(kept.positionClasses.OPS, 'BASOPS');
  assert.equal(kept.positionLetters.LC, 'T');
  assert.deepEqual(kept.positionRadars.PAR, [{ kind: 'approach', airport: 'LTAG' }]);
  assert.deepEqual(kept.airportSurfacePositions, ['GC', 'LC']);
  assert.deepEqual(kept.consolidation.PAR, ['AP']);
  assert.deepEqual(kept.frequencyOwners, ['LTAG']);
  assert.deepEqual(kept.positionServices.LC, ['LTAG/TWR']);
  assert.equal(kept.singleFrequencyApproach.pool.servicePrefix, 'LTAG/SFA-');
  assert.equal(kept.modeCIntruder.reference, 'AGL');
  assert.equal(kept.planFields, undefined, 'an absent optional key stays absent');
  assert.equal(kept.fields, undefined, 'only the kept keys');
  assert.equal(kept.transfers, undefined, 'only the kept keys');
  assert.equal(INCIRLIK.kept('X'), null);
  assert.deepEqual(ALL.kept('CENTER').planFields, ['*']);
});

test('across files: Facilities in displayOrder, roles across them', () => {
  assert.deepEqual(ALL.facilityIds(), ['INCIRLIK', 'CENTER', 'KONYA']);
  assert.deepEqual(ALL.positionsWithRole(ROLES.LC), ['LC', 'KONYA_LC', 'KONYA_LC2']);
  assert.deepEqual(ALL.positionsWithRole(ROLES.LC, 'KONYA'), ['KONYA_LC', 'KONYA_LC2']);
  assert.deepEqual(ALL.positionsWithRole(ROLES.CTR), ['CTR']);
  assert.equal(ALL.facilityOf('KONYA_LC2'), 'KONYA');
  assert.deepEqual(ALL.fieldIds(), ['LTAG', 'LTAN', 'LTAZ']);
});

test('Konya: two fields, two towers (the satellite case)', () => {
  const d = ALL;
  assert.deepEqual(d.fieldsOf('KONYA_LC'), ['LTAN']);
  assert.deepEqual(d.fieldsOf('KONYA_LC2'), ['LTAZ']);
  assert.deepEqual(d.fieldsOf('KONYA_GC1'), ['LTAN']);
  assert.deepEqual(d.fieldsOf('KONYA_GC2'), ['LTAZ']);
  assert.deepEqual(d.fieldsOf('KONYA_PAR'), ['LTAN']);
  assert.deepEqual(d.fieldsOf('KONYA_OPS'), ['LTAN', 'LTAZ']);
  assert.deepEqual(d.fieldsOf('CTR'), []);
  assert.equal(d.runwayOwner('LTAN'), 'KONYA_LC');
  assert.equal(d.runwayOwner('LTAZ'), 'KONYA_LC2');
  assert.equal(d.movementAreaOwner('LTAZ'), 'KONYA_GC2');
  assert.equal(d.fieldOf('LTAZ/02'), 'LTAZ');
  assert.deepEqual(d.runwayEnds('LTAZ/02'), ['LTAZ/02', 'LTAZ/20']);
  assert.equal(d.releaseOwner('LTAZ/20'), 'KONYA_AP');
  assert.deepEqual(d.luawRules('LTAZ/02'), { nightIntersections: ['B'], notVisible: ['C'], departurePointVisible: false });
  assert.equal(d.endGeometry('LTAZ/02').fafNm, 5.2);
  assert.equal(d.endGeometry('LTAG/02'), null, 'an end of another field is not this field\'s');
});

test('the snapshot topology says each Position\'s sections, whether it may make a strip and where one starts (H281)', () => {
  const nowhere = path.join(import.meta.dirname, 'no-such-state');
  const { directory } = loadFacilities({ env: { CRCSYNC_STATE_DIR: nowhere, CRCSYNC_EFSP_FACILITY_DIR: nowhere } });
  const topology = wireTopology(directory);
  const at = Object.fromEntries(topology.flatMap(f => f.positions).map(p => [p.positionId, p]));
  assert.deepEqual(at.LC.sections, ['outbound', 'inbound', 'transit']);
  assert.deepEqual(at.PAR.sections, ['inbound']);
  assert.deepEqual(topology.map(f => f.airports).filter(a => a.length), [[{ field: 'LTAG', positions: ['OPS', 'CD', 'GC', 'LC', 'AP', 'PAR'] }],
    [{ field: 'LTAN', positions: ['KY_OPS', 'KY_GC', 'KY_LC', 'KY_AP'] }]]);
  const centers = [...directory.positionsOf('ANKARA'), 'NIC', 'ERC', 'ATH', 'DAM', 'BEY', 'TLV', 'AMM', 'BAG']; // one per ACC (DES-OPENAIP §5)
  const ship = ['FACSFAC', 'CV_STRIKE', 'CV_MARSHAL', 'CV_DEP', 'CV_PRIFLY'];
  assert.deepEqual(Object.keys(at).filter(p => at[p].mayCreate), ['CD', 'LC', 'AP', ...centers, 'KY_GC', 'KY_LC', 'KY_AP', ...ship]);
  assert.deepEqual(Object.keys(at).filter(p => at[p].startsAirborne), ['LC', 'AP', ...centers, 'KY_LC', 'KY_AP', 'FACSFAC', ...directory.positionsOf('CARRIER')], 'whoever works no field talks to those in the air');
  assert.deepEqual(Object.keys(at).filter(p => !at[p].mayFile), [], 'every Position may file a plan (AIM 5-1-6)');
});

test('the maps of a Position come with the topology, the one that opens first (docs/adr/0201)', () => {
  const nowhere = path.join(import.meta.dirname, 'no-such-state');
  const { directory } = loadFacilities({ env: { CRCSYNC_STATE_DIR: nowhere, CRCSYNC_EFSP_FACILITY_DIR: nowhere } });
  const maps = Object.fromEntries(wireTopology(directory).flatMap(f => f.positions).map(p => [p.positionId, p.maps]));
  assert.deepEqual(maps.LC.map(m => [m.type, m.field]), [['GROUND', 'LTAG'], ['APPROACH', undefined]]);
  assert.ok(Math.abs(maps.GC[0].at.lat - 37.002) < 0.001 && Math.abs(maps.GC[0].at.lon - 35.426) < 0.001, 'the middle of the runway');
  assert.deepEqual(maps.GC[0].ends.map(e => e.name), ['05', '23']);
  assert.deepEqual(maps.AP, [{ type: 'APPROACH' }]);
  for (const p of directory.positionsOf('ANKARA')) assert.deepEqual(maps[p], [{ type: 'CENTER' }]);
  for (const [p, list] of Object.entries(maps)) assert.ok(list.length > 0, `${p} works on some map`);
  assert.deepEqual(ROLE_NAMES.filter(r => !MAPS_OF[r]), [], 'every role has maps');
});

test('the panels that open with a Position at the ship, and the ship for the sign-on map', () => {
  const { directory } = loadFacilities({ env: {} });
  const topology = wireTopology(directory), panels = Object.fromEntries(topology.flatMap(f => f.positions).filter(p => p.panels.length).map(p => [p.positionId, p.panels[0]]));
  assert.deepEqual(panels, { CV_MARSHAL: 'marshalmap', CV_APP_A: 'approachmap', CV_APP_B: 'approachmap', CV_DEP: 'departuremap', CV_BRIDGE: 'bridgeradar', CV_PRIFLY: 'prifly', CV_HANDLER: 'flightdeck' });
  const carrier = topology.find(f => f.facilityId === 'CARRIER');
  assert.deepEqual(carrier.ships.map(s => [s.ship, s.at, s.positions]), [['CVN72', { lat: 35.04, lon: 34.82 }, carrier.positions.map(p => p.positionId)]]);
  assert.deepEqual(topology.filter(f => f !== carrier).flatMap(f => f.ships), []);
});

test("approachesOf: the end's published ones, and the PAR last (docs/adr/0192)", () => {
  const { directory: shipped } = loadFacilities({ env: {} });
  assert.deepEqual(shipped.approachesOf('LTAG/05'), ['ILS', 'TAC', 'PA']);
  assert.deepEqual(shipped.approachesOf('LTAG/99'), []);
});

test('parOf and parEndsOf: an end\'s PAR, the field\'s ends that have one (V26-PLAN-PAR Task 1)', () => {
  const config = read('incirlik');
  config.fields.LTAG.runways[0].ends['23'].par = { tdzeFt: null, tchFt: 50, dhFt: 200, angleDeg: 3 };
  const d = createDirectory([{ id: 'INCIRLIK', config }]);
  assert.deepEqual(d.parOf('LTAG/23'), { tdzeFt: null, tchFt: 50, dhFt: 200, angleDeg: 3 });
  assert.equal(d.parOf('LTAG/05'), null, 'an end without a PAR');
  assert.equal(d.parOf('X/05'), null);
  assert.deepEqual(d.parEndsOf('LTAG'), ['LTAG/23']);
  assert.deepEqual(d.parEndsOf('X'), []);
  d.parOf('LTAG/23').tchFt = 0;
  assert.equal(d.parOf('LTAG/23').tchFt, 50, 'a copy');
  assert.deepEqual(INCIRLIK.parEndsOf('LTAG'), [], 'the fixture has no PAR');
});

test('combinesWith and planPickup answer the file, null without', () => {
  const config = { ...read('incirlik'), combinesWith: { GC: ['LC'], LC: ['GC'] }, planPickup: 'AP' };
  const d = createDirectory([{ config }, facility('center')]);
  assert.deepEqual(d.combinesWith('INCIRLIK'), { GC: ['LC'], LC: ['GC'] });
  assert.equal(d.planPickupOf('INCIRLIK'), 'AP');
  d.combinesWith('INCIRLIK').GC.push('X');
  assert.deepEqual(d.combinesWith('INCIRLIK').GC, ['LC'], 'an answer is a copy');
  for (const id of ['CENTER', 'X']) assert.deepEqual([d.combinesWith(id), d.planPickupOf(id)], [null, null]);
  const [incirlik, center] = wireTopology(d);
  assert.deepEqual(incirlik.combinesWith, { GC: ['LC'], LC: ['GC'] });
  assert.equal('combinesWith' in center, false);
});
