// Proof (docs/wip/DES-ROLES.md §7, §4.3a; ROLES-PLAN-S5 Task S6): a second carrier and a second tactical Facility are
// added by files only (a facility file each, and a hull naming the carrier) and work beside the shipped ones: two Marshal
// stacks, two Cases, two lane sets, an ATO import into each tactical Facility, a launch binding to its own carrier's ATO
// line, and no op of one reaching the other.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { withPaths, FACILITIES, BOARD, MUTATION_LOG, AIRSPACES } from './helpers/with-paths.mjs';
import { carrierFacility, tacticalFacility, secondHull, writeCarriers, writeFacility } from './helpers/fixture-facilities.mjs';
import { crew, act, mustAct, carrierAct, mustCarrierAct } from './helpers/efsp-scenario.mjs';
import { giveFrequencies } from './helpers/frequency-answer.mjs';
import { airspaceFile } from './helpers/airspace-file.mjs';

const require = createRequire(import.meta.url);
const { createEfsp } = require('../src/efsp/index.js');
const { createFacilityConfig } = require('../src/efsp/facility-config.js');

const IRON = fs.readFileSync(new URL('./fixtures/ato/iron-flag-26-3.txt', import.meta.url), 'utf8');
const DAY1 = fs.readFileSync(new URL('./fixtures/ato/incirlik-day1.txt', import.meta.url), 'utf8');
// VIPER11 launches from and recovers to the shipped carrier (UNION); COBRA11 from the second (WASHINGTON).
const ATO_1 = IRON.replace('DEPLOC:OMAM/141200ZSEP/ARRLOC:OMAM/', 'DEPLOC:UNION/141200ZSEP/ARRLOC:UNION/');
const ATO_2 = DAY1.replaceAll('VIPER 11', 'COBRA 11').replace('DEPLOC:LTAG/ARRLOC:LTAG//', 'DEPLOC:WASHINGTON/ARRLOC:WASHINGTON//');
assert.notEqual(ATO_1, IRON);
assert.notEqual(ATO_2, DAY1);

const CREW = {
  CV_MARSHAL: 'CARRIER', CV_PRIFLY: 'CARRIER', TAC_C2: 'TACTICAL',
  C2_CV_MARSHAL: 'CARRIER2', C2_CV_PRIFLY: 'CARRIER2', T2_TAC_C2: 'TACTICAL2',
};

function world() {
  const paths = withPaths('efsp-two-carriers-', { ...FACILITIES, ...BOARD, ...MUTATION_LOG, ...AIRSPACES, CRCSYNC_EFSP_CARRIERS_PATH: 'carriers/efsp-carriers.json' });
  fs.writeFileSync(paths.file('airspaces.json'), airspaceFile({ fallbackFacility: 'CENTER', theaters: {} }));
  writeFacility(paths.file('facilities'), carrierFacility('C2', 'CARRIER2', 6, 'CVN-73'));
  writeFacility(paths.file('facilities'), tacticalFacility('T2', 'TACTICAL2', 7));
  writeCarriers(paths.file('carriers'), [secondHull('CVN-73', 'WASHINGTON', 'CARRIER2')]);
  const efsp = createEfsp({ env: paths.env, facilityConfig: createFacilityConfig({ env: paths.env }), clock: { now: () => Date.UTC(2026, 3, 14, 4, 0), source: 'MISSION' } });
  giveFrequencies(efsp);
  return { efsp, c: crew(efsp, CREW) };
}

const checkIn = (w, marshal, bayId, side) => mustAct(w.efsp, w.c[marshal], marshal, null, {
  kind: 'CreateStrip', bayId, rackId: 'main', stripType: 'CV_RECOVERY', flightData: { sideNumber: side, aircraftType: 'FA18C' },
});
const stackOf = (w, hullId) => Object.values(w.efsp.carrierStore.getRecord(hullId).stacks).flatMap(s => s.entries.map(e => e.flightDataId));

test('two carriers by files only: each hull is its Facility, and the views say which', () => {
  const { efsp } = world();
  assert.deepEqual(efsp.carrierStore.getAll().map(v => [v.hullId, v.facilityId]), [['CVN-72', 'CARRIER'], ['CVN-73', 'CARRIER2']]);
  assert.deepEqual(efsp.facilityConfig.feedOrder('CARRIER2', 'CV_APP'), ['C2_CV_APP1', 'C2_CV_APP2']);
});

test('two Marshal stacks: a check-in at one is in its stack only, told one of its own lanes', () => {
  const w = world();
  const a = checkIn(w, 'CV_MARSHAL', 'cv-marshal-stack', '301');
  const b = checkIn(w, 'C2_CV_MARSHAL', 'c2-cv-marshal-stack', '401');
  assert.equal(a.facilityId || 'CARRIER', 'CARRIER');
  assert.deepEqual(stackOf(w, 'CVN-72'), [a.flightDataId]);
  assert.deepEqual(stackOf(w, 'CVN-73'), [b.flightDataId]);
  const laneOf = (hullId, fd) => w.efsp.carrierStore.getRecord(hullId).stacks.MAIN.entries.find(e => e.flightDataId === fd).lane;
  assert.ok(['CV_APP1', 'CV_APP2'].includes(laneOf('CVN-72', a.flightDataId)));
  assert.ok(['C2_CV_APP1', 'C2_CV_APP2'].includes(laneOf('CVN-73', b.flightDataId)), laneOf('CVN-73', b.flightDataId));
});

test('two Cases: PriFly sets its own ship\'s; the other ship\'s stays', () => {
  const w = world();
  const before = w.efsp.carrierStore.caseValue('CVN-72');
  const to = before === 'I' ? 'III' : 'I';
  const r = mustCarrierAct(w.efsp, w.c.C2_CV_PRIFLY, 'C2_CV_PRIFLY', { kind: 'SetCarrierState', field: 'case', value: to });
  assert.equal(r.ack.carrier.hullId, 'CVN-73');
  assert.equal(r.ack.carrier.facilityId, 'CARRIER2');
  assert.equal(w.efsp.carrierStore.caseValue('CVN-73'), to);
  assert.equal(w.efsp.carrierStore.caseValue('CVN-72'), before);
});

test('no op of one carrier reaches the other: another carrier\'s hull is FACILITY_MISMATCH', () => {
  const w = world();
  const before = JSON.stringify(w.efsp.carrierStore.getRecord('CVN-72'));
  const r = carrierAct(w.efsp, w.c.C2_CV_PRIFLY, 'C2_CV_PRIFLY', { kind: 'SetCarrierState', field: 'altimeter', value: 30.01 }, { hullId: 'CVN-72' });
  assert.deepEqual([r.ack.ok, r.ack.reason], [false, 'FACILITY_MISMATCH']);
  assert.match(r.ack.detail, /C2_CV_PRIFLY is a Position of CARRIER2; hull CVN-72 is CARRIER's/);
  assert.equal(JSON.stringify(w.efsp.carrierStore.getRecord('CVN-72')), before);
  // and a stack op at one carrier's Board never names the other's stack
  const a = checkIn(w, 'CV_MARSHAL', 'cv-marshal-stack', '301');
  const cross = carrierAct(w.efsp, w.c.C2_CV_MARSHAL, 'C2_CV_MARSHAL', { kind: 'Remove', flightDataId: a.flightDataId, closeUp: false });
  assert.equal(cross.ack.ok, false, 'CVN-73 has no such flight');
  assert.deepEqual(stackOf(w, 'CVN-72'), [a.flightDataId]);
});

function importAto(w, positionId, text) {
  const member = w.c[positionId];
  const p = w.efsp.handleMessage(member.session, { version: 1, type: 'efsp-ato-preview', requestId: 'r', actingPositionId: positionId, text }).ack;
  assert.equal(p.ok, true, JSON.stringify(p));
  const res = w.efsp.handleMessage(member.session, {
    version: 1, type: 'efsp-ato-mutation', clientMutationId: crypto.randomUUID(), actingPositionId: positionId,
    op: { kind: 'ImportAto', text, textSha1: p.preview.textSha1, choices: [] },
  });
  assert.equal(res.ack.ok, true, JSON.stringify(res.ack));
  return res.ack;
}
const missions = (w, facilityId) => w.efsp.boardStoreFor(facilityId).getAll().filter(s => s.stripType === 'MISSION' && s.state !== 'DROPPED');
const flightOf = (w, callsign) => w.efsp.flightDataStore.getAll().filter(f => f.identity.callsign === callsign);

test('an ATO import into each tactical Facility lands on that Facility\'s tasked Bay', () => {
  const w = world();
  const one = importAto(w, 'TAC_C2', ATO_1);
  const two = importAto(w, 'T2_TAC_C2', ATO_2);
  assert.equal(one.facilityId, 'TACTICAL');
  assert.equal(two.facilityId, 'TACTICAL2');
  assert.ok(missions(w, 'TACTICAL').length > 0);
  assert.ok(missions(w, 'TACTICAL2').length > 0);
  assert.ok(missions(w, 'TACTICAL').every(s => s.bayId === 'tac-c2-tasked'));
  assert.ok(missions(w, 'TACTICAL2').every(s => s.bayId === 't2-tac-c2-tasked'));
  const ids = (f) => new Set(missions(w, f).map(s => s.flightDataId));
  for (const id of ids('TACTICAL')) assert.ok(!ids('TACTICAL2').has(id), 'no line on both');
  assert.equal(flightOf(w, 'COBRA11')[0].ato.carrier.hullId, 'CVN-73');
  assert.equal(flightOf(w, 'VIPER11')[0].ato.carrier.hullId, 'CVN-72');
});

test('a launch binds to its own carrier\'s ATO line only', () => {
  const w = world();
  importAto(w, 'TAC_C2', ATO_1);
  importAto(w, 'T2_TAC_C2', ATO_2);
  const [cobra] = flightOf(w, 'COBRA11');
  const [viper] = flightOf(w, 'VIPER11');
  const launch = (prifly, bayId, callsign) => act(w.efsp, w.c[prifly], prifly, null, {
    kind: 'CreateStrip', bayId, rackId: 'main', stripType: 'CV_LAUNCH', flightData: { sideNumber: '301', callsign, aircraftType: 'F-16C' },
  });
  const viperAt2 = launch('C2_CV_PRIFLY', 'c2-cv-prifly-launch', 'VIPER11');
  assert.equal(viperAt2.ok, true, JSON.stringify(viperAt2));
  assert.notEqual(viperAt2.strip.flightDataId, viper.flightDataId, 'VIPER11\'s line names UNION: not this carrier\'s');
  const cobraAt2 = launch('C2_CV_PRIFLY', 'c2-cv-prifly-launch', 'COBRA11');
  assert.equal(cobraAt2.strip.flightDataId, cobra.flightDataId, 'COBRA11\'s line names WASHINGTON');
  const viperAt1 = launch('CV_PRIFLY', 'cv-prifly-launch', 'VIPER11');
  assert.equal(viperAt1.strip.flightDataId, viper.flightDataId);
});
