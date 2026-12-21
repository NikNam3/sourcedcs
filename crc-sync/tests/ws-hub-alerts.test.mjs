import { test } from 'node:test';
import assert from 'node:assert/strict';

/* The one alert list on the wire (STATE-MODEL-PLAN-S4-ALERTS Task 2): efsp-alerts carries every kind as
 * `{ id, kind, tracks, flights, audible, shownAt, suppressedAt? }`, a session gets an alert only while it sees every
 * track of it, and efsp-alert-suppress names the alert by id whatever its kind. Ids are test data only (ADR 0132). */

const { default: WsHub } = await import('../src/ws-hub.js');
const { default: TrackStore } = await import('../src/tracks.js');
const { default: CollaborativeStore } = await import('../src/collab-store.js');
const { createAlerts } = await import('../src/alerts/index.js');
const { loadAlertingConfig } = await import('../src/alerting-config.js');
const { fakeWs } = await import('./helpers/ws.mjs');

const KT = 0.514444;
const NOW = 1_000_000;
const NM_LAT = 1 / 60;
const AP = { facilityId: 'F1', positionId: 'P_A' };
const track = (id, over) => ({ id, callsign: `T${id}`, category: 1, lat: 37, lon: 35, alt: 3000, course: 0, groundSpeed: 400 * KT, verticalSpeed: 0, firstSeenAt: NOW - 60000, ...over });

function setUp() {
  const tracks = [track(1, { lat: 37, course: 0 }), track(2, { lat: 37 + 10 * NM_LAT, course: 180 })];
  const m = createAlerts({ trackStore: { getAll: () => tracks }, config: loadAlertingConfig().conflictAlert, clock: { now: () => 7 } });
  m.tick(NOW);
  const hub = new WsHub({ trackStore: new TrackStore(), collabStore: new CollaborativeStore(), alerts: m });
  const ws = fakeWs();
  const session = { controllerId: 'a', who: 'a', lastSent: new Map([['1', 1], ['2', 1]]), labelRevs: new Map(),
    coverage: { conflictAlert: true, signedOnPositions: [{ ...AP, isPrimary: true }] } };
  hub._sessions.set(ws, session);
  hub.broadcastEfspAlerts({ alerts: m.getAll(), alertFor: (x, p) => m.deliverableTo(x, p), alertAs: (x, p) => m.presentFor(x, p) });
  return { m, hub, ws, session };
}

test('efsp-alerts: one list, every record with id, kind, tracks, flights, audible and shownAt', () => {
  const { ws } = setUp();
  const frame = ws.of('efsp-alerts').pop();
  assert.deepEqual(Object.keys(frame).sort(), ['alerts', 'type', 'version']);
  const [a] = frame.alerts;
  assert.equal(a.kind, 'CA');
  assert.deepEqual(a.tracks, ['1', '2']);
  assert.deepEqual(a.flights, []);
  assert.equal(a.audible, true);
  assert.deepEqual(a.shownAt, [AP.positionId]);
});

test('efsp-alerts: an alert one of whose tracks the session does not see is not sent', () => {
  const { m, hub, ws, session } = setUp();
  session.lastSent.delete('2');
  hub.broadcastEfspAlerts({ alerts: m.getAll(), alertFor: (x, p) => m.deliverableTo(x, p), alertAs: (x, p) => m.presentFor(x, p) });
  assert.deepEqual(ws.of('efsp-alerts').pop().alerts, []);
});

test('efsp-alert-suppress: by alert id; an unknown id is NOT_FOUND, the old message type is not answered', () => {
  const { hub, ws, session } = setUp();
  hub._onMessage(ws, session, JSON.stringify({ type: 'efsp-alert-suppress', clientMutationId: 'c', alertId: '1|2', actingPositionId: AP.positionId, suppress: true }));
  assert.equal(ws.of('efsp-alert-suppress-ack').pop().ok, true);
  assert.deepEqual(ws.of('efsp-alerts').pop().alerts[0].suppressedAt, [AP.positionId]);
  hub._onMessage(ws, session, JSON.stringify({ type: 'efsp-alert-suppress', clientMutationId: 'd', alertId: 'nope', actingPositionId: AP.positionId, suppress: true }));
  assert.equal(ws.of('efsp-alert-suppress-ack').pop().refusal.code, 'NOT_FOUND');
  hub._onMessage(ws, session, JSON.stringify({ type: 'efsp-conflict-suppress', clientMutationId: 'e', conflictId: '1|2', actingPositionId: AP.positionId, suppress: false }));
  assert.equal(ws.of('efsp-conflict-suppress-ack').length, 0);
});
