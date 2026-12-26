// The strips' tracks through the world feed with radars (docs/adr/0213): two targets that cross, a gap in the coverage, a code
// that comes back, a restart. Over a real flight store; one invented radar that sweeps every second.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { storeKit, create, entry, ok, flightNamed } from './helpers/flight-store-kit.mjs';
import { fixtureLookups, INCIRLIK_ROLES } from './helpers/flight-lookups.mjs';
import { trackerOf } from './helpers/tracker.mjs';

const require = createRequire(import.meta.url);
const { createWorldFeed } = require('../src/flight-runtime/world-feed/ticker.js');
const { STALE_MS } = require('../src/flight-runtime/world-feed/bindings.js');
const { ROLES } = require('../src/facility/roles.js');

const SWEEP_MS = 1000;
const KT = 360;             // a tenth of a mile a second
const STEP = 0.1 / 60;      // the same in degrees of latitude
const NO_AIRSPACES = { state: () => 'NONE', all: () => [] };

/** A track is `{ id, lat, lon, course, code, seen }`: it flies on every second, and the radar has it while `seen`. */
function radarKit() {
  const kit = storeKit();
  const tracks = new Map();
  const returns = new Map(); // track id -> the last return
  const trackStore = { getAll: () => [...tracks.values()], get: (id) => tracks.get(String(id)) ?? null, clears: 0 };
  const views = new Map();
  const viewAt = (t) => ({ trackId: t.id, lat: t.lat, lon: t.lon, courseDeg: t.course, groundSpeedKt: KT, code: t.code ?? null, airborne: true, onRunway: () => null });
  const trackView = { viewAt, trackOf: (t) => { const v = viewAt(t); views.set(t.id, v); return v; }, viewOf: (id) => views.get(id) ?? null, forget: (id) => views.delete(id) };
  const now = () => kit.t.wall;
  const radar = { now, of: () => ({ sweepMs: SWEEP_MS, radarIds: new Set(['r1']),
    contacts: new Map([...returns].map(([id, at]) => [id, { at, sweepMs: SWEEP_MS, ssr: true }])) }) };
  const lookupsFor = () => fixtureLookups({ roles: { ...INCIRLIK_ROLES, CTR: ROLES.CTR }, mayCreate: () => true });
  const k = { kit, tracks, trackStore };
  k.boot = () => {
    k.store = kit.make({ lookupsFor });
    k.tracker = trackerOf(trackView, now, { radar, whoseRadars: () => ['ANY'] });
    k.feed = createWorldFeed({ store: k.store, trackStore, trackView, tracker: k.tracker, lookupsFor, airspaces: NO_AIRSPACES,
      clock: { now: () => kit.t.now }, wallClock: { now }, log: { warn: () => {} } });
  };
  k.put = (id, over) => tracks.set(id, { id, category: 1, lat: 37, lon: 35, course: 0, seen: true, ...tracks.get(id), ...over });
  k.seconds = (n) => {
    for (let i = 0; i < n; i += 1) {
      kit.t.now += 1000;
      kit.t.wall += 1000;
      for (const t of tracks.values()) {
        t.lat += STEP * Math.cos(t.course * Math.PI / 180);
        if (t.seen) returns.set(t.id, kit.t.wall);
      }
      k.feed.tick();
    }
  };
  k.fl = (callsign) => flightNamed(k.store, callsign);
  k.bound = (callsign) => k.fl(callsign).bindings.track;
  k.contact = (callsign) => k.fl(callsign).facts.radarId.state;
  k.coast = (callsign) => k.tracker.coastOf(k.fl(callsign).id)?.state ?? null;
  k.make = (callsign, hat = 'AP', over = {}) => { ok(k.store, create(hat, callsign, { airborne: true, ...over })); return k.fl(callsign).id; };
  k.identify = (callsign, hat = 'AP') => ok(k.store, entry(k.store, hat, k.fl(callsign).id, 'radarId', 'identify'));
  k.boot();
  k.put('FAR', { lat: 10 });        // the picture is filled: silence counts from here
  k.seconds(STALE_MS / 1000 + 1);
  return k;
}

test('a primary-only track follows its target, and may change to another where they cross', () => {
  const k = radarKit();
  const id = k.make('VIPER11');
  k.put('T1', { lat: 37, course: 0 });
  k.put('T2', { lat: 37 + 20 * STEP, course: 180 });  // head on, no strip
  k.seconds(1);
  assert.equal(k.feed.bindByHand(id, 'T1'), true);
  k.seconds(5);
  assert.equal(k.bound('VIPER11'), 'T1');
  // where they meet the radar has T1 no more; the other is right there
  k.seconds(3);
  k.put('T1', { seen: false });
  k.seconds(3);
  assert.equal(k.bound('VIPER11'), 'T2', 'it is on the wrong aircraft, as a real one can be');
  assert.equal(k.fl('VIPER11').bindings.byHand, true);
  k.put('T1', { seen: true });
  assert.equal(k.feed.bindByHand(id, 'T1'), true, 'the controller puts it right');
  k.seconds(3);
  assert.equal(k.bound('VIPER11'), 'T1');
});

test('with its own code a track never changes: it coasts beside another target', () => {
  const k = radarKit();
  k.make('VIPER11', 'AP', { beacon: '4321' });
  k.make('VIPER12', 'AP', { beacon: '5555' });
  k.put('T1', { code: '4321' });
  k.put('T2', { code: '5555', lat: 37 + STEP });
  k.seconds(3);
  assert.deepEqual([k.bound('VIPER11'), k.bound('VIPER12')], ['T1', 'T2']);
  k.put('T1', { seen: false });
  k.seconds(4);
  assert.deepEqual([k.bound('VIPER11'), k.coast('VIPER11'), k.bound('VIPER12')], [undefined, 'CST', 'T2']);
});

test('a gap: CST, moved on; radar contact lost at 30 s; the code brings the track back, the approach identifies', () => {
  const k = radarKit();
  const id = k.make('VIPER11', 'AP', { beacon: '4321' });
  k.put('T1', { code: '4321' });
  k.seconds(3);
  k.identify('VIPER11');
  k.put('T1', { seen: false });
  k.seconds(10);
  assert.deepEqual([k.coast('VIPER11'), k.contact('VIPER11'), k.bound('VIPER11')], ['CST', 'IDENTIFIED', undefined]);
  const at = k.tracker.viewOf(id);
  assert.equal(at.coasting, true);
  assert.ok(Math.abs(at.lat - k.tracks.get('T1').lat) < STEP / 10, 'it flew straight on, and so did the label');
  assert.deepEqual(k.tracker.coasting().map(c => [c.callsign, c.target]), [['VIPER11', 'T1']]);
  k.seconds(25);
  assert.deepEqual([k.coast('VIPER11'), k.contact('VIPER11')], ['LIST', 'CONTACT_LOST']);
  assert.equal(k.tracker.viewOf(id), null);
  k.put('T1', { seen: true });
  k.seconds(2);
  assert.deepEqual([k.bound('VIPER11'), k.coast('VIPER11'), k.contact('VIPER11')], ['T1', null, 'CONTACT_LOST'], '5-3-4 a: the approach identifies it');
  k.identify('VIPER11');
  assert.equal(k.contact('VIPER11'), 'IDENTIFIED');
});

test('at a Center the automation identifies the returning code (5-3-3 d)', () => {
  const k = radarKit();
  k.make('VIPER11', 'CTR', { beacon: '4321' });
  k.put('T1', { code: '4321' });
  k.seconds(3);
  k.identify('VIPER11', 'CTR');
  k.put('T1', { seen: false });
  k.seconds(35);
  assert.equal(k.contact('VIPER11'), 'CONTACT_LOST');
  k.put('T1', { seen: true });
  k.seconds(2);
  assert.equal(k.contact('VIPER11'), 'IDENTIFIED');
});

test('primary-only it comes back by itself while it coasts, not from the list; after 5 min the track is over', () => {
  const k = radarKit();
  const id = k.make('VIPER11');
  k.put('T1');
  k.seconds(1);
  k.feed.bindByHand(id, 'T1');
  k.seconds(2);
  k.put('T1', { seen: false });
  k.seconds(15);
  assert.equal(k.coast('VIPER11'), 'CST');
  k.put('T1', { seen: true });
  k.seconds(1);
  assert.deepEqual([k.bound('VIPER11'), k.fl('VIPER11').bindings.byHand], ['T1', true]);
  k.put('T1', { seen: false });
  k.seconds(35);
  k.put('T1', { seen: true });
  k.seconds(5);
  assert.deepEqual([k.bound('VIPER11'), k.coast('VIPER11')], [undefined, 'LIST']);
  k.seconds(300);
  assert.equal(k.coast('VIPER11'), null);
  assert.equal(k.fl('VIPER11').life.state, 'ACTIVE', 'the strip stays');
});

test('an emergency code on the target is still its aircraft', () => {
  const k = radarKit();
  k.make('VIPER11', 'AP', { beacon: '4321' });
  k.put('T1', { code: '4321' });
  k.seconds(3);
  k.put('T1', { code: '7700' });
  k.seconds(3);
  assert.equal(k.bound('VIPER11'), 'T1');
  assert.equal(k.fl('VIPER11').facts.emergency.state, 'DISTRESS');
});

test('a restart keeps the bindings and counts no silence until the picture has filled', () => {
  const k = radarKit();
  const id = k.make('VIPER11');
  k.put('T1');
  k.seconds(1);
  k.feed.bindByHand(id, 'T1');
  k.seconds(2);
  k.put('T1', { seen: false });
  k.boot();
  k.seconds(8);
  assert.equal(k.bound('VIPER11'), 'T1');
  k.put('T1', { seen: true });
  k.seconds(10);
  assert.deepEqual([k.bound('VIPER11'), k.fl('VIPER11').bindings.byHand], ['T1', true]);
});
