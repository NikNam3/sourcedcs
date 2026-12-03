// Two carriers through the hub (DES-ROLES §7, §4.3a; ROLES-PLAN-S7 Task P3b): what a session holding one carrier's
// Positions is sent of the other's, through WsHub's one delivery path (deliverEfsp / _deliver, read-scope.js).
// A real EFSP facade (the shipped files plus CARRIER2 on hull CVN-73) behind a real WsHub, a fake socket per session.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { withPaths, FACILITIES, BOARD, MUTATION_LOG, AIRSPACES } from './helpers/with-paths.mjs';
import { carrierFacility, secondHull, writeCarriers, writeFacility } from './helpers/fixture-facilities.mjs';
import { fakeWs } from './helpers/ws.mjs';
import { airspaceFile } from './helpers/airspace-file.mjs';

const require = createRequire(import.meta.url);
const { createEfsp } = require('../src/efsp/index.js');
const { createFacilityConfig } = require('../src/efsp/facility-config.js');
const WsHub = require('../src/ws-hub.js');
const TrackStore = require('../src/tracks.js');
const CollaborativeStore = require('../src/collab-store.js');

function world() {
  const paths = withPaths('efsp-two-carriers-delivery-', { ...FACILITIES, ...BOARD, ...MUTATION_LOG, ...AIRSPACES, CRCSYNC_EFSP_CARRIERS_PATH: 'carriers/efsp-carriers.json' });
  fs.writeFileSync(paths.file('airspaces.json'), airspaceFile({ fallbackFacility: 'CENTER', theaters: {} }));
  writeFacility(paths.file('facilities'), carrierFacility('C2', 'CARRIER2', 6, 'CVN-73'));
  writeCarriers(paths.file('carriers'), [secondHull('CVN-73', 'WASHINGTON', 'CARRIER2')]);
  const efsp = createEfsp({ env: paths.env, facilityConfig: createFacilityConfig({ env: paths.env }), clock: { now: () => Date.UTC(2026, 3, 14, 4, 0), source: 'MISSION' } });
  const Hub = WsHub.default || WsHub;
  const hub = new Hub({ trackStore: new (TrackStore.default || TrackStore)(), collabStore: new (CollaborativeStore.default || CollaborativeStore)(), efsp });
  const clients = new Set();
  hub._wss = { clients };
  let n = 0;
  const connect = (name, signedOn) => {
    const ws = fakeWs();
    clients.add(ws);
    hub._onConnect(ws, { crcUser: { name } });
    const session = hub._sessions.get(ws);
    for (const [facilityId, ids] of Object.entries(signedOn)) hub._onMessage(ws, session, JSON.stringify({ type: 'efsp-set-positions', facilityId, signedOn: ids }));
    ws.sent.length = 0;
    return { ws, session, send: (msg) => hub._onMessage(ws, session, JSON.stringify({ version: 1, clientMutationId: `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, ...msg })) };
  };
  return { efsp, hub, connect };
}

const deltasFor = (ws, facilityId) => ws.of('efsp-board-delta').filter(d => d.facilityId === facilityId);
const stripIdsIn = (ws, facilityId) => deltasFor(ws, facilityId).flatMap(d => ((d.strips || {}).updated || []).map(s => s.stripId));
const reset = (...clients) => { for (const c of clients) c.ws.sent.length = 0; };

test('a check-in at CARRIER2: its Board delta, as read-scope.js says, reaches every session that reads ALL, the carrier-only one too', () => {
  const w = world();
  const one = w.connect('one', { CARRIER: ['CV_MARSHAL', 'CV_PRIFLY'] });
  const two = w.connect('two', { CARRIER2: ['C2_CV_MARSHAL', 'C2_CV_PRIFLY'] });
  const jtac = w.connect('jtac', { TACTICAL: ['JTAC'] });
  assert.equal(w.efsp.readScopeKey(one.session), 'ALL', 'a carrier Position reads ALL (authority: no readScope OWNED)');
  assert.equal(w.efsp.readScopeKey(two.session), 'ALL');
  assert.match(w.efsp.readScopeKey(jtac.session), /^OWNED:/, 'a JTAC reads what it owns');
  two.send({ type: 'efsp-mutation', actingPositionId: 'C2_CV_MARSHAL', op: { kind: 'CreateStrip', bayId: 'c2-cv-marshal-stack', rackId: 'main', stripType: 'CV_RECOVERY', flightData: { sideNumber: '401', aircraftType: 'FA18C' } } });
  const [ack] = two.ws.of('efsp-mutation-ack');
  assert.equal(ack.ok, true, JSON.stringify(ack));
  assert.equal(ack.facilityId, 'CARRIER2');
  assert.deepEqual(stripIdsIn(two.ws, 'CARRIER2'), [ack.strip.stripId]);
  // Pinned (ADR 0080, H58): a session that reads ALL is sent every Board's deltas; the client shows each Facility's own.
  assert.deepEqual(stripIdsIn(one.ws, 'CARRIER2'), [ack.strip.stripId], 'CARRIER\'s session is sent CARRIER2\'s delta (read scope ALL)');
  assert.equal(deltasFor(one.ws, 'CARRIER').length, 0, 'and no CARRIER delta: CARRIER\'s Board did not move');
  assert.deepEqual(stripIdsIn(jtac.ws, 'CARRIER2'), [], 'the OWNED session is sent none of CARRIER2\'s Strips');
});

test('and the reverse: a check-in at CARRIER moves only CARRIER\'s Board; CARRIER2\'s session is sent it under CARRIER', () => {
  const w = world();
  const one = w.connect('one', { CARRIER: ['CV_MARSHAL'] });
  const two = w.connect('two', { CARRIER2: ['C2_CV_MARSHAL'] });
  const seq2 = w.efsp.boardStoreFor('CARRIER2').currentSeq;
  one.send({ type: 'efsp-mutation', actingPositionId: 'CV_MARSHAL', op: { kind: 'CreateStrip', bayId: 'cv-marshal-stack', rackId: 'main', stripType: 'CV_RECOVERY', flightData: { sideNumber: '301', aircraftType: 'FA18C' } } });
  const [ack] = one.ws.of('efsp-mutation-ack');
  assert.equal(ack.facilityId, 'CARRIER');
  assert.equal(w.efsp.boardStoreFor('CARRIER2').currentSeq, seq2, 'CARRIER2\'s Board did not move');
  assert.equal(deltasFor(two.ws, 'CARRIER2').length, 0);
  assert.deepEqual(stripIdsIn(two.ws, 'CARRIER'), [ack.strip.stripId], 'sent under CARRIER, never as CARRIER2\'s');
});

test('a directed frame for a CARRIER2 Position reaches only the session signed on to it, never a CARRIER-only session; and the reverse', () => {
  const w = world();
  const one = w.connect('one', { CARRIER: ['CV_MARSHAL'] });
  const two = w.connect('two', { CARRIER2: ['C2_CV_MARSHAL'] });
  const frame = (facilityId, positionId) => ({ version: 1, type: 'efsp-undo-voided', facilityId, positionId, stripId: null, actionId: `a-${positionId}` });
  w.hub._deliver({ directed: [{ facilityId: 'CARRIER2', positionId: 'C2_CV_MARSHAL', frame: frame('CARRIER2', 'C2_CV_MARSHAL') }] });
  assert.equal(two.ws.of('efsp-undo-voided').length, 1);
  assert.equal(one.ws.of('efsp-undo-voided').length, 0, 'CARRIER\'s session never hears of a CARRIER2 Position\'s undo');
  reset(one, two);
  w.hub._deliver({ directed: [{ facilityId: 'CARRIER', positionId: 'CV_MARSHAL', frame: frame('CARRIER', 'CV_MARSHAL') }] });
  assert.equal(one.ws.of('efsp-undo-voided').length, 1);
  assert.equal(two.ws.of('efsp-undo-voided').length, 0);
  // a Position id of the other carrier named under this one is nobody's
  reset(one, two);
  w.hub._deliver({ directed: [{ facilityId: 'CARRIER', positionId: 'C2_CV_MARSHAL', frame: frame('CARRIER', 'C2_CV_MARSHAL') }] });
  assert.equal(one.ws.sent.length + two.ws.sent.length, 0);
});

test('the hull views: a carrier op at CARRIER2 changes CVN-73 only; its delta goes where read-scope.js says (everybody: a hull is not a flight)', () => {
  const w = world();
  const one = w.connect('one', { CARRIER: ['CV_PRIFLY'] });
  const two = w.connect('two', { CARRIER2: ['C2_CV_PRIFLY'] });
  const jtac = w.connect('jtac', { TACTICAL: ['JTAC'] });
  const before72 = JSON.stringify(w.efsp.carrierStore.getRecord('CVN-72'));
  two.send({ type: 'efsp-carrier-mutation', actingPositionId: 'C2_CV_PRIFLY', op: { kind: 'SetCarrierState', field: 'altimeter', value: 29.95 } });
  const [ack] = two.ws.of('efsp-carrier-ack');
  assert.equal(ack.ok, true, JSON.stringify(ack));
  assert.equal(ack.carrier.hullId, 'CVN-73');
  assert.equal(JSON.stringify(w.efsp.carrierStore.getRecord('CVN-72')), before72, 'CVN-72 untouched');
  // Pinned: the carrier delta is the whole carrier store's view (every hull, each naming its Facility), and it is not a
  // flight (read-scope.js filters only Strips and their flight data), so every session is sent it, an OWNED one too.
  const views = (ws) => ws.of('efsp-carrier-delta').flatMap(m => (m.carriers && m.carriers.updated) || []);
  for (const ws of [one.ws, two.ws, jtac.ws]) {
    assert.deepEqual(views(ws).map(v => [v.hullId, v.facilityId]), [['CVN-72', 'CARRIER'], ['CVN-73', 'CARRIER2']]);
    assert.equal(views(ws).find(v => v.hullId === 'CVN-72').rev, 0, 'CVN-72 is sent unchanged');
    assert.equal(views(ws).find(v => v.hullId === 'CVN-73').rev, 1);
  }
});
