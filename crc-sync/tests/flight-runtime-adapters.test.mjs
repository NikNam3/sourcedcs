// The surveillance and conflict-alert adapters over flight records (STATE-MODEL-PLAN-S2 Task 13; DES §5.1, §5.9;
// docs/adr/0059 identity, docs/adr/0147 track control, ADR 0118 which pairs). The engine-world rows use a fake store
// (`{ world }`); the last rows run over a real FlightStore (bind, unbind, a new world after each change).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { engineWorld } from './helpers/flight-engine-world.mjs';
import { storeKit, create, ok, flightNamed } from './helpers/flight-store-kit.mjs';

const require = createRequire(import.meta.url);
const { identityFeed } = require('../src/flight-runtime/adapters/identity.js');
const { trackControlOf, flightControlOf, controlPositions, conflictAlertExemptions, alertsAsTracked } =
  require('../src/flight-runtime/adapters/track-control.js');
const { openRequest } = require('../src/flight/requests.js');

const ROUTE = { from: 'LC', to: 'AP', flow: 'outbound' };
const fakeStore = (w) => ({ world: () => w });
const bound = (w, flightId, track) => { w.flights[flightId] = { ...w.flights[flightId], bindings: { track } }; return w; };

test('callsign of a bound track (DES §5.1: a bound flight\'s callsign wins; ADR 0059)', () => {
  const feed = identityFeed(fakeStore(bound(engineWorld(), 'f1', '17')));
  assert.equal(feed.callsignOfTrack('17'), 'CSF1');
  assert.equal(feed.callsignOfTrack(17), 'CSF1', 'a numeric track id reads the same');
  assert.equal(feed.flightOfTrack('17').id, 'f1');
  assert.deepStrictEqual([...feed.trackedFlights()], [['17', 'f1']]);
});

test('unbound track has none', () => {
  const feed = identityFeed(fakeStore(bound(engineWorld(), 'f1', '17')));
  assert.equal(feed.callsignOfTrack('18'), null);
  assert.equal(feed.flightOfTrack('18'), null);
  assert.deepStrictEqual(trackControlOf(fakeStore(engineWorld()))('18'), []);
});

test('an ENDED flight names no track, and two ACTIVE flights on one track name none (no first match)', () => {
  const w = bound(bound(engineWorld({ ended: ['f2'] }), 'f2', '20'), 'f1', '17');
  bound(w, 'f3', '17');
  const feed = identityFeed(fakeStore(w));
  assert.equal(feed.callsignOfTrack('20'), null, 'ENDED: the flight is not correlated any more');
  assert.equal(feed.callsignOfTrack('17'), null, 'two flights claim 17: nobody');
  assert.deepStrictEqual([...feed.trackedFlights()], []);
});

test('track control is the holder (ADR 0147: the Position working the flight; 5-4-5)', () => {
  const w = bound(engineWorld({ f1: { control: ['HELD', { holder: 'LC' }] } }), 'f1', '17');
  bound(w, 'f2', '18');                                           // f2's control is NONE
  const of = trackControlOf(fakeStore(w));
  assert.deepStrictEqual(of('17'), ['LC']);
  assert.deepStrictEqual(of('18'), [], 'nobody holds control: nobody is shown its alert (H176)');
  assert.deepStrictEqual(flightControlOf(fakeStore(w))('f1'), ['LC']);
});

test('and the receiver while agreed (5-4-5, 2-1-15: transfer agreed, control not yet moved)', () => {
  const w = bound(engineWorld({ f1: { control: ['TRANSFER_AGREED', { holder: 'LC', receiving: { position: 'AP' },
    route: ROUTE, trigger: 'AIRBORNE' }] } }), 'f1', '17');
  assert.deepStrictEqual(trackControlOf(fakeStore(w))('17'), ['LC', 'AP']);
  const outside = engineWorld({ f1: { control: ['TRANSFER_AGREED', { holder: 'LC', receiving: { outside: 'MIL OPS' },
    route: null, trigger: 'AIRBORNE' }] } });
  assert.deepStrictEqual(controlPositions(outside, outside.flights.f1), ['LC'], 'an outside agency is no Position');
});

test('the offered Position too while the offer is open (ADR 0147 §1: a handoff in progress counts at both ends)', () => {
  const offer = openRequest({ id: 'r1', subjectId: 'f1', fact: 'control', from: 'LC', to: 'AP', basedOnVersion: 0,
    transition: { kind: 'agree', args: { receiving: { position: 'AP' }, route: ROUTE, trigger: 'AIRBORNE' } } });
  const release = openRequest({ id: 'r2', subjectId: 'f1', fact: 'clearance', from: 'LC', to: 'GC', basedOnVersion: 0,
    transition: { kind: 'released', args: {} } });
  const w = bound(engineWorld({ f1: { control: ['HELD', { holder: 'LC' }] }, requests: [offer, release] }), 'f1', '17');
  assert.deepStrictEqual(trackControlOf(fakeStore(w))('17'), ['LC', 'AP'], 'a release request is no control');
  const answered = { ...offer, state: 'REFUSED' };
  const w2 = bound(engineWorld({ f1: { control: ['HELD', { holder: 'LC' }] }, requests: [answered] }), 'f1', '17');
  assert.deepStrictEqual(trackControlOf(fakeStore(w2))('17'), ['LC'], 'an unable ends it');
});

test('the conflict alert\'s exemptions answer none until stage 4 (1A; H207 no formation detection)', () => {
  const ex = conflictAlertExemptions();
  assert.equal(ex.activeMarsaFor('f1'), null, 'no MARSA relation: the consumer reads a relation or null');
  assert.equal(ex.isCarrierFlight('f1'), false);
  assert.equal(ex.flightSizeOf('f1'), 1, 'a size of 1 claims no wingman');
});

test('a VFR flight with no code alerts as untracked (P/CG CONFLICT ALERT, MODE C INTRUDER ALERT; ADR 0118)', () => {
  const w = engineWorld({ f1: { rules: ['VFR'] }, f2: { rules: ['VFR'] }, f3: { rules: ['SVFR'] } });
  w.flights.f1 = { ...w.flights.f1, beacon: null };
  w.flights.f2 = { ...w.flights.f2, beacon: null, facts: { ...w.flights.f2.facts,
    clearance: { ...w.flights.f2.facts.clearance, values: { ...w.flights.f2.facts.clearance.values, code: '4321' } } } };
  w.flights.f3 = { ...w.flights.f3, beacon: null };
  const tracked = alertsAsTracked(fakeStore(w));
  assert.equal(tracked('f1'), false, 'VFR, squawking 1200: unknown');
  assert.equal(tracked('f2'), true, 'VFR with an assigned code (Q35: clearance code first): on flight following');
  assert.equal(tracked('f3'), true, 'SVFR is under a clearance (7-5-1)');
  assert.equal(tracked('nobody'), false);
});

test('over a real store: bound, unbound, and the index follows each new world', () => {
  const kit = storeKit();
  const store = kit.make();
  ok(store, create('CD', 'VIPER11', { beacon: '4101' }));
  const f = flightNamed(store, 'VIPER11');
  const feed = identityFeed(store);
  const control = trackControlOf(store);
  assert.equal(feed.callsignOfTrack('31'), null);
  assert.equal(store.bind(f.id, { track: '31' }), true);
  assert.equal(feed.callsignOfTrack('31'), 'VIPER11');
  assert.deepStrictEqual(control('31'), ['CD'], 'S3: the making hat holds control');
  assert.equal(store.bind(f.id, { track: null }), true);
  assert.equal(feed.callsignOfTrack('31'), null);
  assert.deepStrictEqual(control('31'), []);
});
