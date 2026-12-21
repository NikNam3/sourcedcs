import { test } from 'node:test';
import assert from 'node:assert/strict';

/* Pairs never compared (STATE-MODEL-PLAN-S4-ALERTS Task 4; H207; JO 7110.65BB 5-13-1 c.1(b), 5-14-6 c.2; 2-1-13):
 * the tracks of one formation (the lead's bound track and each member's, from the relation's stored identities) and
 * the flights of a RECORDED MARSA. Never from the radar picture: an unjoined wingman alerts like anyone else. */

const { createInhibits } = await import('../src/alerts/inhibits.js');
const { createAlerts } = await import('../src/alerts/index.js');
const { loadAlertingConfig } = await import('../src/alerting-config.js');

const cfg = loadAlertingConfig().conflictAlert;
const KT = 0.514444;
const NOW = 1_000_000;
const NM_LAT = 1 / 60;
const track = (id, over) => ({ id, callsign: `T${id}`, category: 1, lat: 37, lon: 35, alt: 3000, course: 0, groundSpeed: 400 * KT, verticalSpeed: 0, firstSeenAt: NOW - 60000, ...over });

const active = (id, track) => ({ id, life: { state: 'ACTIVE' }, bindings: { track } });
const formation = (state, lead, members) => ({ id: 'r1', kind: 'formation', state,
  parties: [{ role: 'lead', flightId: lead }, ...members.map(m => ({ role: 'member', flightId: m.flightId }))],
  values: { type: 'STANDARD', breakupFix: null, members } });
const marsa = (state, flights) => ({ id: 'r2', kind: 'marsa', state, parties: flights.map(f => ({ role: 'participant', flightId: f })), values: {} });

function storeOf(world) { return { world: () => world }; }

test('a JOINED formation: each member\'s stored track belongs to the lead\'s flight; after a split it does not', () => {
  const world = { flights: { fA: active('fA', 1) }, relations: { r1: formation('JOINED', 'fA', [{ flightId: 'fB', bindings: { track: 2 } }, { flightId: 'fC', bindings: {} }]) } };
  const inh = createInhibits(storeOf(world));
  assert.deepEqual([...inh.formationMemberTracks()], [['2', 'fA']], 'a member with no stored track adds nothing');
  world.relations.r1 = formation('SPLIT', 'fA', [{ flightId: 'fB', bindings: { track: 2 } }]);
  assert.deepEqual([...inh.formationMemberTracks()], []);
});

test('a formation whose lead is not ACTIVE inhibits nothing', () => {
  const world = { flights: { fA: { ...active('fA', 1), life: { state: 'ENDED' } } }, relations: { r1: formation('JOINED', 'fA', [{ flightId: 'fB', bindings: { track: 2 } }]) } };
  assert.deepEqual([...createInhibits(storeOf(world)).formationMemberTracks()], []);
});

test('MARSA: the flights of a RECORDED relation are never compared; terminated, they are', () => {
  const world = { flights: {}, relations: { r2: marsa('RECORDED', ['fA', 'fB', 'fC']) } };
  const inh = createInhibits(storeOf(world));
  assert.equal(inh.inhibitedPair('fA', 'fC'), true);
  assert.equal(inh.inhibitedPair('fA', 'fD'), false);
  assert.equal(inh.inhibitedPair('fA', 'fA'), true, 'one flight');
  world.relations.r2 = marsa('TERMINATED', ['fA', 'fB']);
  assert.equal(inh.inhibitedPair('fA', 'fB'), false);
});

test('through the alerts: a joined wingman never alerts against its lead, alerts against others from its own position; split, it is untracked again', () => {
  const lead = track(1, { lat: 37, lon: 35, course: 0 });
  const wing = track(2, { lat: 37, lon: 35 + 0.2 / 48, course: 0 });
  const other = track(3, { lat: 37 + 10 * NM_LAT, lon: 35 + 0.1 / 48, course: 180 });
  const world = { flights: { fA: active('fA', 1), fC: active('fC', 3) }, relations: { r1: formation('JOINED', 'fA', [{ flightId: 'fB', bindings: { track: 2 } }]) } };
  const inh = createInhibits(storeOf(world));
  const m = createAlerts({ trackStore: { getAll: () => [lead, wing, other] }, config: cfg, reportsAltitude: () => true,
    trackedFlights: () => new Map([['1', 'fA'], ['3', 'fC']]), ...inh });
  m.tick(NOW);
  assert.deepEqual(m.getAll().map(c => `${c.id}:${c.kind}`).sort(), ['1|3:CA', '2|3:CA']);
  world.relations.r1 = formation('SPLIT', 'fA', [{ flightId: 'fB', bindings: { track: 2 } }]);
  m.tick(NOW);
  assert.deepEqual(m.getAll().map(c => `${c.id}:${c.kind}`).sort(), ['1|2:MCI', '1|3:CA', '2|3:MCI']);
});

test('through the alerts: a MARSA pair raises nothing, a receiver\'s joined wingman neither', () => {
  const tanker = track(1, { lat: 37, lon: 35, course: 0 });
  const receiver = track(2, { lat: 37 - 0.5 * NM_LAT, lon: 35, course: 0, groundSpeed: 420 * KT });
  const wing = track(3, { lat: 37 - 0.5 * NM_LAT, lon: 35 + 0.3 / 48, course: 0, groundSpeed: 420 * KT });
  const world = { flights: { fT: active('fT', 1), fR: active('fR', 2) },
    relations: { r1: formation('JOINED', 'fR', [{ flightId: 'fW', bindings: { track: 3 } }]), r2: marsa('RECORDED', ['fT', 'fR']) } };
  const m = createAlerts({ trackStore: { getAll: () => [tanker, receiver, wing] }, config: cfg, reportsAltitude: () => true,
    trackedFlights: () => new Map([['1', 'fT'], ['2', 'fR']]), ...createInhibits(storeOf(world)) });
  m.tick(NOW);
  assert.deepEqual(m.getAll(), []);
  world.relations.r2 = marsa('TERMINATED', ['fT', 'fR']);
  m.tick(NOW);
  assert.ok(m.getAll().length >= 1, 'terminated: the tanker alerts against the receivers again');
});
