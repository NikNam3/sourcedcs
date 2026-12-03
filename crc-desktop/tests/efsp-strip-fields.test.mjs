// The per-Position field lists (strip-fields.js, docs/adr/0056) and the rules
// they were written to. Each rule came from a controller reading the Strip:
// a field a Position never uses costs Strip height on every flight.
// Reachability — everything left off is still in the expanded view — is held
// by efsp-ui-reachability.test.mjs, per (strip type, Position).

import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

import { BLOCK_MAPS } from '../app/public/js/panels/efsp/strip-template.js';
import { COMPACT_BLOCKS_BY_ROLE, COMPACT_BLOCKS_BY_STRIP_TYPE, compactBlocksFor, faceLayoutFor, fieldSpanFor, MTR_BLOCKS_BY_ROLE, leadingFlightName, isCarrierStrip, CASE_I_HIDDEN_BLOCKS, faceRowStartsFor, WHEN_SET_BLOCKS, ALTITUDE_FIELD_SPANS } from '../app/public/js/panels/efsp/strip-fields.js';
import { hasMtrData, mtrLostCommsAdvisory } from '../app/public/js/panels/efsp/mtr-advisory.js';
import { setAirportSurfacePositions } from '../app/public/js/airport-surface.js';
import { FULL_ROW_BLOCKS, oneLine } from '../app/public/js/panels/efsp/route-row.js';
import { shippedTopology } from './helpers/topology-fixture.mjs';
import { setFacilityTopology } from '../app/public/js/panels/efsp/facility-topology.js';

// The Facility directory is the snapshot's (DES-ROLES §4.7): the shipped one.
setFacilityTopology(shippedTopology());

const everyList = () => Object.entries(COMPACT_BLOCKS_BY_ROLE)
  .flatMap(([stripType, byPos]) => Object.entries(byPos).map(([positionId, list]) => ({ stripType, positionId, list })));

test('every field a Position shows is a Block its strip type actually has', () => {
  for (const { stripType, positionId, list } of everyList()) {
    const missing = list.filter(id => !(id in BLOCK_MAPS[stripType]));
    assert.deepEqual(Array.from(missing), [], `${stripType} at ${positionId}`);
  }
});

test('TYPE already carries the aircraft and wake, so neither gets a field of its own', () => {
  for (const { stripType, positionId, list } of everyList()) {
    assert.ok(list.includes('3'), `${stripType} at ${positionId} has no TYPE`);
    assert.equal(list.includes('3A') || list.includes('3B'), false, `${stripType} at ${positionId}`);
  }
});

test('CID and TAIL are on no Strip', () => {
  for (const { stripType, positionId, list } of everyList()) {
    assert.equal(list.includes('4') || list.includes('3C'), false, `${stripType} at ${positionId}`);
  }
});

test('HOOK is Tower\'s alone', () => {
  for (const { stripType, positionId, list } of everyList()) {
    if (positionId === 'LC') continue;
    assert.equal(list.includes('3F'), false, `${stripType} at ${positionId}`);
  }
});

test('ORDNANCE: always on Tower\'s face; on APP, CTR and the tactical Positions only once it is not CLEAN (H55, S-L12)', () => {
  // decisions.md H55 and S-L12 (crc-sync's docs/adr/0069), after H51's MTR
  // precedent: a field that is almost always CLEAN earns its place on the face
  // only while it says something. Everywhere else it is in the expanded view.
  const flightData = (ordnanceState) => ({ military: { ordnanceState } });
  for (const { stripType, positionId, list } of everyList()) {
    assert.equal(list.includes('3G'), positionId === 'LC' || (positionId === 'OPS' && stripType === 'DEPARTURE'), `static list ${stripType} at ${positionId}`);
  }
  const whenSet = [
    ...['DEPARTURE', 'ARRIVAL', 'OVERFLIGHT'].flatMap(stripType => ['AP', 'CTR'].map(p => [stripType, p])),
    ...['TAC_C2', 'AIC', 'GCI', 'JTAC'].map(p => ['MISSION', p]),
  ];
  for (const [stripType, positionId] of whenSet) {
    for (const quiet of [undefined, null, { military: null }, flightData('CLEAN'), flightData(null), flightData('')]) {
      assert.equal(compactBlocksFor(stripType, positionId, quiet).includes('3G'), false, `${stripType} at ${positionId}, ${JSON.stringify(quiet)}`);
    }
    for (const state of ['HUNG', 'LOADED', 'EXPENDED']) {
      assert.ok(compactBlocksFor(stripType, positionId, flightData(state)).includes('3G'), `${stripType} at ${positionId}, ${state}`);
    }
  }
  for (const stripType of ['DEPARTURE', 'ARRIVAL']) {
    assert.ok(compactBlocksFor(stripType, 'LC', flightData('CLEAN')).includes('3G'), `${stripType} at TWR, CLEAN`);
    assert.ok(compactBlocksFor(stripType, 'LC').includes('3G'), `${stripType} at TWR, no FDR`);
  }
  // UI-A U1: OPS records the load state, so a DEPARTURE at OPS carries it always.
  assert.ok(compactBlocksFor('DEPARTURE', 'OPS', flightData('CLEAN')).includes('3G'), 'DEPARTURE at OPS, CLEAN');
  for (const positionId of ['OPS', 'CD', 'GC']) {
    for (const stripType of ['DEPARTURE', 'ARRIVAL']) {
      if (positionId === 'OPS' && stripType === 'DEPARTURE') continue;
      assert.equal(compactBlocksFor(stripType, positionId, flightData('HUNG')).includes('3G'), false, `${stripType} at ${positionId}`);
    }
  }
});

test('a set ORDNANCE goes before the MTR group, which starts its own row', () => {
  const list = compactBlocksFor('ARRIVAL', 'AP', { military: { ordnanceState: 'HUNG', mtr: { designator: 'IR107' } } });
  assert.ok(list.includes('9G-MTR'), 'MTR group drawn');
  assert.ok(list.indexOf('3G') < list.indexOf('9G-MTR'));
});

test('a runway field only on the airfield Positions', () => {
  // The Block that is the runway differs by strip type: 8A on DEPARTURE, 8B on ARRIVAL.
  const runwayBlock = { DEPARTURE: '8A', ARRIVAL: '8B' };
  for (const { stripType, positionId, list } of everyList()) {
    const rwy = runwayBlock[stripType];
    if (!rwy || ['OPS', 'CD', 'GC', 'LC', 'AP', 'SFA'].includes(positionId)) continue;
    assert.equal(list.includes(rwy), false, `${stripType} at ${positionId} shows a runway`);
  }
});

test('FREQ only where a controller works more than one frequency', () => {
  for (const { stripType, positionId, list } of everyList()) {
    if (['OPS', 'CD', 'GC', 'LC'].includes(positionId)) {
      assert.equal(list.includes('22'), false, `${stripType} at ${positionId} sits on one frequency`);
    }
  }
  // A departure's frequency is the one it calls on: AP and CTR keep FREQ on their arrivals and overflights only
  // (human 2026-12-02).
  for (const positionId of ['AP', 'CTR']) {
    assert.equal(compactBlocksFor('DEPARTURE', positionId).includes('22'), false, `DEPARTURE at ${positionId}`);
    for (const stripType of ['ARRIVAL', 'OVERFLIGHT']) assert.ok(compactBlocksFor(stripType, positionId).includes('22'), `${stripType} at ${positionId}`);
  }
});

test('STATE is on no Strip — the tab header says it', () => {
  for (const stripType of Object.keys(BLOCK_MAPS)) {
    for (const positionId of [...Object.keys(COMPACT_BLOCKS_BY_ROLE[stripType] || {}), undefined]) {
      const list = compactBlocksFor(stripType, positionId);
      assert.equal(list.includes('25') || list.includes('M25'), false, `${stripType} at ${positionId}`);
    }
  }
});

test('a Position no list names falls back to its strip type, filtered to the strip type\'s Blocks', () => {
  const list = compactBlocksFor('ARRIVAL', 'NOBODY');
  assert.ok(list.includes('9A-VECTOR'));
  assert.equal(list.some(id => !(id in BLOCK_MAPS.ARRIVAL)), false);
});

// ── §9.4 MTR group (crc-sync's docs/adr/0062) ────────────────────────────────

const everyMtrList = () => Object.entries(MTR_BLOCKS_BY_ROLE)
  .flatMap(([stripType, byPos]) => Object.entries(byPos).map(([positionId, list]) => ({ stripType, positionId, list })));
const flightDataWithMtr = (mtr) => ({ military: { mtr }, clearance: { altitude: { entries: [] } } });

test('every MTR list names Blocks its strip type has, and only 9G-*/9H-* ids', () => {
  for (const { stripType, positionId, list } of everyMtrList()) {
    for (const id of list) {
      assert.ok(id in BLOCK_MAPS[stripType], `${stripType} at ${positionId}: ${id}`);
      assert.match(id, /^9[GH]-/, `${stripType} at ${positionId}: ${id}`);
    }
  }
});

test('every MTR list starts with 9G-MTR — the CSS row start keys on it', () => {
  for (const { stripType, positionId, list } of everyMtrList()) assert.equal(list[0], '9G-MTR', `${stripType} at ${positionId}`);
});

test('M11 is prominent: the exit fix and estimate come before the entry fields', () => {
  for (const { stripType, positionId, list } of everyMtrList()) {
    if (!list.includes('9G-ENTRY')) continue;
    for (const m11 of ['9H-EXIT', '9H-TIME']) {
      if (!list.includes(m11)) continue;
      assert.ok(list.indexOf(m11) < list.indexOf('9G-ENTRY') && list.indexOf(m11) < list.indexOf('9G-TIME'), `${stripType} at ${positionId}`);
    }
  }
});

test('GC, LC and MISSION get no MTR group', () => {
  for (const stripType of Object.keys(MTR_BLOCKS_BY_ROLE)) {
    assert.equal(MTR_BLOCKS_BY_ROLE[stripType].GC, undefined, `${stripType} GND`);
    assert.equal(MTR_BLOCKS_BY_ROLE[stripType].LC, undefined, `${stripType} TWR`);
  }
  assert.equal(MTR_BLOCKS_BY_ROLE.MISSION, undefined);
});

test('compactBlocksFor without flight data, or with one that has no MTR, is exactly what it was', () => {
  const noMtr = { ...flightDataWithMtr({ designator: null, exitFix: '' }), clearance: { altitude: { entries: [{ status: 'ACTIVE', value: 24000 }] } } };
  for (const { stripType, positionId } of everyList()) {
    assert.deepEqual(Array.from(compactBlocksFor(stripType, positionId, noMtr)), Array.from(compactBlocksFor(stripType, positionId)), `${stripType} at ${positionId}`);
    assert.equal(compactBlocksFor(stripType, positionId).some(id => /^9[GH]-/.test(id)), false);
  }
});

test('any one MTR field brings the group — the trigger is not the designator', () => {
  const list = Array.from(compactBlocksFor('DEPARTURE', 'CTR', flightDataWithMtr({ exitFix: 'F' })));
  assert.deepEqual(list.slice(-MTR_BLOCKS_BY_ROLE.DEPARTURE.CTR.length), Array.from(MTR_BLOCKS_BY_ROLE.DEPARTURE.CTR));
  assert.deepEqual(Array.from(compactBlocksFor('DEPARTURE', 'LC', flightDataWithMtr({ exitFix: 'F' }))), Array.from(compactBlocksFor('DEPARTURE', 'LC')));
});

test('hasMtrData: false for nothing, true for any one value', () => {
  for (const flightData of [null, {}, { military: null }, flightDataWithMtr({}), flightDataWithMtr({ designator: null, exitFix: '', exitEstimateUtc: null })]) {
    assert.equal(hasMtrData(flightData), false, JSON.stringify(flightData));
  }
  for (const key of ['designator', 'entryFix', 'entryTimeUtc', 'exitFix', 'exitEstimateUtc', 'requestedAltitudeAfterExit']) {
    assert.equal(hasMtrData(flightDataWithMtr({ [key]: key.endsWith('Utc') ? 1466519520000 : 'X' })), true, key);
  }
});

test('mtrLostCommsAdvisory states the rule, shows the ACTIVE ALT, admits the missing half, never reads 9H-ALT', () => {
  assert.equal(mtrLostCommsAdvisory(flightDataWithMtr({})), null);
  const flightData = {
    military: { mtr: { designator: 'IR107', requestedAltitudeAfterExit: 'FL230' } },
    clearance: { altitude: { entries: [{ value: 'FL120', status: 'SUPERSEDED' }, { value: 'FL180', status: 'ACTIVE' }] } },
  };
  const text = mtrLostCommsAdvisory(flightData);
  assert.match(text, /§9\.4/);
  assert.match(text, /FL180/);
  assert.match(text, /not available in this system/);
  assert.doesNotMatch(text, /FL230|FL120/);
  assert.match(mtrLostCommsAdvisory(flightDataWithMtr({ exitFix: 'E' })), /none posted \(ALT is empty\)/);
});

// §9.6 alert status (crc-sync docs/adr/0070, decisions.md H56).
test('ALERT (14E) is on OPS, CD, GC and LC — the ground Positions — and nowhere else', () => {
  for (const { stripType, positionId, list } of everyList()) {
    const expected = stripType === 'DEPARTURE' && ['OPS', 'CD', 'GC', 'LC'].includes(positionId);
    assert.equal(list.includes('14E'), expected, `${stripType} at ${positionId}`);
  }
  assert.equal(BLOCK_MAPS.ARRIVAL['14E'], undefined);
  assert.equal(BLOCK_MAPS.OVERFLIGHT['14E'], undefined);
  assert.equal(BLOCK_MAPS.DEPARTURE['14E'].label, 'ALERT');
});

// crc-sync docs/adr/0156: a carrier Strip carries only what its controller needs, the side number leading; the callsign is never
// on its face; a Case I flight shows no squawk, EAT or assignments.
test('carrier Strips: the ADR 0156 Blocks, side number first, no callsign on the face', () => {
  assert.deepEqual(compactBlocksFor('CV_LAUNCH', 'CV_PRIFLY', null), ['C18', 'C2', 'C20', '5', '9A-VECTOR', '9A-SPEED', '7A']);
  assert.deepEqual(compactBlocksFor('CV_RECOVERY', 'CV_MARSHAL', null), ['C18', 'C2', 'C12', 'C7', 'C8', '5', '9A-VECTOR', '9A-SPEED', '7A']);
  assert.deepEqual(compactBlocksFor('FINAL', 'PAR', null), ['C1', 'C2', '9A-VECTOR', '7A'], 'PAR keeps its talk-down');
  assert.deepEqual([...CASE_I_HIDDEN_BLOCKS].sort(), ['5', '7A', '9A-SPEED', '9A-VECTOR', 'C8']);
  assert.equal(fieldSpanFor('C18', true), fieldSpanFor('C1'), 'the side number takes the callsign\'s width');
  assert.equal(isCarrierStrip({ stripType: 'CV_RECOVERY' }), true);
  assert.equal(isCarrierStrip({ stripType: 'FINAL' }), false);
  // handed to the Marshal from CTR with no side number: the callsign leads until one is typed
  const handed = { identity: { callsign: 'VIPER11' }, military: { carrier: { sideNumber: null } } };
  assert.equal(compactBlocksFor('CV_RECOVERY', 'CV_MARSHAL', handed)[0], 'C1');
  assert.equal(compactBlocksFor('CV_RECOVERY', 'CV_MARSHAL', { ...handed, military: { carrier: { sideNumber: '301' } } })[0], 'C18');
});

test('a Case I carrier flight: no squawk, no EAT, no heading, speed or altitude on its face', async () => {
  const cs = await import('../app/public/js/panels/efsp/carrier-state.js');
  cs.applyEfspCarrierSnapshot({ carriers: [{ hullId: 'CVN-72', facilityId: 'CARRIER', recoveryCase: { value: 'III' }, derived: { MAIN: [], CASE_I: [{ flightDataId: 'f1', caseValue: 'I' }] } }] });
  const strip = { stripType: 'CV_RECOVERY', state: 'STACK', flightDataId: 'f1', ownerPositionId: 'CV_MARSHAL', facilityId: 'CARRIER' };
  assert.deepEqual(compactBlocksFor('CV_RECOVERY', 'CV_MARSHAL', null, strip), ['C18', 'C2', 'C12', 'C7']);
  const iii = { ...strip, flightDataId: 'f2' };
  assert.equal(compactBlocksFor('CV_RECOVERY', 'CV_MARSHAL', null, iii).includes('9A-VECTOR'), true, 'not in the Case I stack: the ship\'s Case (III)');
  cs._resetEfspCarrierStateForTest();
});

test('leadingFlightName (H124): a carrier Strip is named by its side number, else the callsign; any other Strip by the callsign', () => {
  const fd = (side) => ({ identity: { callsign: 'NAVY 1' }, military: { carrier: { sideNumber: side } } });
  assert.equal(leadingFlightName({ stripType: 'CV_RECOVERY' }, fd(' 204 ')), '204');
  assert.equal(leadingFlightName({ stripType: 'CV_LAUNCH' }, fd('  ')), 'NAVY 1', 'no side number: the callsign');
  assert.equal(leadingFlightName({ stripType: 'FINAL', ownerPositionId: 'PAR' }, fd('205')), 'NAVY 1');
  assert.equal(leadingFlightName(null, fd('205')), 'NAVY 1');
  assert.equal(leadingFlightName({ stripType: 'CV_RECOVERY' }, null), '');
});

test('a VFR strip shows callsign, type, code, VFR/ALT, HDG, SPEED, and RWY at an airport-surface Position or once set', () => {
  setAirportSurfacePositions({ INCIRLIK: ['GC', 'LC'] });
  try {
    assert.deepEqual(Array.from(compactBlocksFor('VFR', 'LC', null)), ['1', '3', '5', '7A', '9A-VECTOR', '9A-SPEED', '8A']);
    assert.deepEqual(Array.from(compactBlocksFor('VFR', 'AP', null)), ['1', '3', '5', '7A', '9A-VECTOR', '9A-SPEED']);
    assert.ok(compactBlocksFor('VFR', 'AP', { filed: { departureRunway: '23' } }).includes('8A'), 'a set runway is shown');
    for (const id of compactBlocksFor('VFR', 'LC', null)) assert.ok(BLOCK_MAPS.VFR[id], id);
    // Nothing that does not apply to a VFR: no route, destination, release, void, clearance steps.
    for (const id of ['9', '8B', '14A', '14D', '21', '10']) assert.equal(BLOCK_MAPS.VFR[id], undefined, id);
  } finally { setAirportSurfacePositions({}); }
});

// Lane U-STRIP-ATIS (human 2026-11-10): the ATIS code (Block 10) is on every ARRIVAL Strip's face, whichever Position
// holds it, and on a DEPARTURE at GC and LC (CD already had it). Same flight data field on both strip types.
test('ATIS (10) is on every ARRIVAL face and on a DEPARTURE at GC and LC', () => {
  assert.deepEqual(BLOCK_MAPS.ARRIVAL['10'].target, BLOCK_MAPS.DEPARTURE['10'].target);
  assert.equal(BLOCK_MAPS.ARRIVAL['10'].label, 'ATIS');
  for (const positionId of [...Object.keys(COMPACT_BLOCKS_BY_ROLE.ARRIVAL), 'NOLIST', null]) {
    assert.ok(compactBlocksFor('ARRIVAL', positionId, null).includes('10'), `ARRIVAL at ${positionId}`);
  }
  for (const positionId of ['GC', 'LC']) {
    assert.ok(compactBlocksFor('DEPARTURE', positionId, null).includes('10'), `DEPARTURE at ${positionId}`);
  }
  for (const positionId of ['OPS', 'CD', 'AP', 'CTR']) {
    assert.equal(compactBlocksFor('DEPARTURE', positionId, null).includes('10'), false, `DEPARTURE at ${positionId}`);
  }
});

// Lane U-STRIP-FACE (SF-Q2 a): the route is never a grid field; it is the face's bottom row, on every face that shows it.
test('faceLayoutFor splits the face: the route goes to the bottom rows, everything else stays in the grid, in order', () => {
  const lists = [...everyList(), ...Object.entries(COMPACT_BLOCKS_BY_STRIP_TYPE).map(([stripType, list]) => ({ stripType, positionId: 'NOLIST', list }))];
  let withRoute = 0;
  for (const { stripType, positionId } of lists) {
    const all = compactBlocksFor(stripType, positionId, null);
    const { fields, rows } = faceLayoutFor(stripType, positionId, null);
    const where = `${stripType} at ${positionId}`;
    assert.deepEqual([...fields, ...rows].sort(), [...all].sort(), `${where}: the split loses or adds a Block`);
    assert.deepEqual(fields, all.filter(id => !FULL_ROW_BLOCKS.includes(id)), `${where}: grid order`);
    assert.deepEqual(rows, all.filter(id => FULL_ROW_BLOCKS.includes(id)), `${where}: rows`);
    if (all.includes('9')) { withRoute++; assert.deepEqual(rows, ['9'], `${where}: the route is the bottom row`); }
  }
  assert.ok(withRoute >= 9, `the route is on ${withRoute} faces`);
  assert.equal(fieldSpanFor('9'), 1, 'no grid width left for a Block that is not in the grid');
});

test('a route is stored as one line: a pasted newline is a space', () => {
  assert.equal(oneLine('LTAG DCT\r\nERGEP\nDCT'), 'LTAG DCT ERGEP DCT');
  assert.equal(oneLine(null), '');
});

// ── Human 2026-12-02: the CD face in CRAFT order, the fields shown only when set ──

const fd = (over = {}) => ({
  identity: { trackDegradationFlag: 'NONE', ...(over.identity || {}) },
  filed: { stereoRouteName: null, ...(over.filed || {}) },
  assigned: { departureRelease: 'RELEASED', ...(over.assigned || {}) },
});

test('CD reads its clearance in CRAFT order, in fixed rows, with no runway or ATIS; CRUS ALT sits with the non-CRAFT items', () => {
  const all = fd({ filed: { stereoRouteName: 'BLUE1' } });
  const held = { stripType: 'DEPARTURE', release: { state: 'RELEASE_REQUIRED', source: 'ON_REQ' } };
  assert.deepEqual(compactBlocksFor('DEPARTURE', 'CD', all, held), ['1', '8B', '9F', '21', '5', '8', '3', '14D', '7', '14E', '14A', '9']);
  const face = faceLayoutFor('DEPARTURE', 'CD', all, held);
  assert.deepEqual(face.rows, ['9']);
  assert.deepEqual(face.rowStarts, ['8B', '8']);
  for (const id of ['8A', '10']) assert.equal(compactBlocksFor('DEPARTURE', 'CD', all).includes(id), false, id);
  assert.ok(compactBlocksFor('DEPARTURE', 'CD', all).includes('7'), 'CRUS ALT on the face (human 2026-12-03)');
});

test('a row start that is hidden passes to the next field of its row', () => {
  assert.deepEqual(faceRowStartsFor('DEPARTURE', 'CD', ['1', '21', '5', '8', '3']), ['21', '8']);
  assert.deepEqual(faceRowStartsFor('DEPARTURE', 'GC', ['1', '3']), []);
});

test('OPS has no runway field', () => {
  assert.equal(compactBlocksFor('DEPARTURE', 'OPS', fd()).includes('8A'), false);
});

test('RELEASE is on the face at CD, GC and LC while the stamp says something: never for AUTO or the whole stack (docs/adr/0174)', () => {
  const strip = (state, source) => ({ stripType: 'DEPARTURE', release: { state, source } });
  for (const positionId of ['CD', 'GC', 'LC']) {
    assert.equal(compactBlocksFor('DEPARTURE', positionId, fd(), strip('RELEASED', 'AUTO')).includes('14A'), false, `${positionId} AUTO`);
    assert.equal(compactBlocksFor('DEPARTURE', positionId, fd(), strip('RELEASED', 'SELF')).includes('14A'), false, `${positionId} SELF`);
    assert.equal(compactBlocksFor('DEPARTURE', positionId, fd(), null).includes('14A'), false, `${positionId} no stamp`);
    for (const [state, source] of [['RELEASED', 'ANSWER'], ['HOLD_FOR_RELEASE', 'ANSWER'], ['RELEASE_TIME', 'ANSWER'], ['EDCT', 'TIME'], ['CALL_FOR_RELEASE', 'TIME'], ['RELEASE_REQUIRED', 'ON_REQ']]) {
      assert.ok(compactBlocksFor('DEPARTURE', positionId, fd(), strip(state, source)).includes('14A'), `${positionId} ${state}`);
    }
  }
  // DES-RELEASE-2 §8.2: off AP's and CTR's faces (supersedes UI-A U5 there).
  for (const positionId of ['AP', 'CTR']) assert.equal(compactBlocksFor('DEPARTURE', positionId, fd(), strip('HOLD_FOR_RELEASE', 'ANSWER')).includes('14A'), false, positionId);
});

test('STEREO is on the face only once set, except at OPS, which files it', () => {
  assert.equal(compactBlocksFor('DEPARTURE', 'CD', fd()).includes('9F'), false);
  assert.ok(compactBlocksFor('DEPARTURE', 'CD', fd({ filed: { stereoRouteName: 'BLUE1' } })).includes('9F'));
  assert.ok(compactBlocksFor('DEPARTURE', 'OPS', fd()).includes('9F'));
});

test('DEGR is on a departure face only once a degradation is flagged', () => {
  for (const positionId of ['AP', 'CTR']) {
    assert.equal(compactBlocksFor('DEPARTURE', positionId, fd()).includes('5A'), false, positionId);
    assert.ok(compactBlocksFor('DEPARTURE', positionId, fd({ identity: { trackDegradationFlag: 'MODE_C_FAILED' } })).includes('5A'), positionId);
  }
  assert.ok(compactBlocksFor('ARRIVAL', 'AP', fd()).includes('5A'), 'arrivals keep it');
});

test('WHEN_SET_BLOCKS names only Blocks the strip types have', () => {
  for (const [id, rule] of Object.entries(WHEN_SET_BLOCKS)) {
    for (const t of rule.stripTypes) assert.ok(Object.prototype.hasOwnProperty.call(BLOCK_MAPS[t], id), `${t} ${id}`);
  }
});

test('the assigned altitude with its ⌿ takes two columns, on the strip types where that Block is the altitude', () => {
  assert.equal(fieldSpanFor('21', false, 'DEPARTURE'), 2);
  assert.equal(fieldSpanFor('7', false, 'ARRIVAL'), 2);
  assert.equal(fieldSpanFor('7A', false, 'OVERFLIGHT'), 2);
  assert.equal(fieldSpanFor('21', false, 'ARRIVAL'), 1, 'SCRATCH2 on an arrival');
  assert.equal(fieldSpanFor('7', false, 'DEPARTURE'), 1, 'CRUS ALT on a departure');
  for (const [t, spans] of Object.entries(ALTITUDE_FIELD_SPANS)) for (const id of Object.keys(spans)) assert.equal(BLOCK_MAPS[t][id].interlock, 'ALTITUDE', `${t} ${id}`);
});
