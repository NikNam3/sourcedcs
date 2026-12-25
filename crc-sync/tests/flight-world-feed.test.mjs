// The world feed (STATE-MODEL-PLAN-S2 Task 10; S5; docs/wip/DES-STATE-MODEL.md §5.1, §5.9; questions.md Q27, Q29,
// Q33, Q35-Q37): bindings by code and by hand, world events from the bound track, the clock's void times, the 1 Hz
// recheck and the NO_PARTY end, over a real flight store (the fixture lookups, a fake track store and track view).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { storeKit, create, entry, ok, flightNamed } from './helpers/flight-store-kit.mjs';
import { fixtureLookups, INCIRLIK_ROUTES } from './helpers/flight-lookups.mjs';
import { trackerOf } from './helpers/tracker.mjs'; // no radar asked: flight-tracker-feed.test.mjs has them

const require = createRequire(import.meta.url);
const { createWorldFeed, flightRecheckTicker } = require('../src/flight-runtime/world-feed/ticker.js');
const { STALE_MS } = require('../src/flight-runtime/world-feed/bindings.js');
const { NO_PARTY_MS } = require('../src/flight-runtime/world-feed/clock-events.js');

/** No airspace known (airspace-grants.test.mjs has some). */
const NO_AIRSPACES = { state: () => 'NONE', all: () => [] };
const LSO = Object.freeze({ from: 'CD', outside: 'LSO', flow: 'outbound' });

/**
 * A store, a feed and a fake picture. A track is `{ id, code, airborne, gs (kt), runway (the end onRunway answers),
 * category }`; the fake view is the track as the machines read it, and the lookups' `track(id)` reads it through the
 * flight's binding as the real lookups do. `outside: true` adds the route CD → outside LSO (released at once);
 * `untowered: true` takes the tower away from every field (void times are for those, 4-3-4 f).
 */
function feedKit({ outside = false, untowered = false } = {}) {
  const kit = storeKit();
  const tracks = new Map();
  const views = new Map();
  const forgotten = [];
  const trackStore = { getAll: () => [...tracks.values()], get: (id) => tracks.get(String(id)) ?? null, clears: 0 };
  const viewOf = (t) => ({ trackId: String(t.id), code: t.code ?? null, airborne: t.airborne ?? false, groundSpeedKt: t.gs ?? 0,
    altFt: null, onRunway: () => t.runway ?? null });
  const trackView = {
    trackOf: (t) => { const v = viewOf(t); views.set(String(t.id), v); return v; },
    viewOf: (id) => views.get(String(id)) ?? null,
    forget: (id) => { forgotten.push(id); views.delete(String(id)); },
  };
  const routes = (from) => [...INCIRLIK_ROUTES, ...(outside ? [LSO] : [])].filter(r => r.from === from).map(r => structuredClone(r));
  const lookupsFor = (world) => fixtureLookups({ staffed: (p) => kit.staffed.has(p), routes, ...(untowered ? { towered: () => false } : {}),
    track: (id) => { const t = world.flights[id]?.bindings?.track; return t === undefined ? null : trackView.viewOf(t); } });
  const store = kit.make({ lookupsFor });
  const feed = createWorldFeed({ store, trackStore, trackView, tracker: trackerOf(trackView, () => kit.t.wall), lookupsFor, airspaces: NO_AIRSPACES, clock: { now: () => kit.t.now },
    wallClock: { now: () => kit.t.wall }, log: { warn: (m, d) => kit.logs.push(['warn', m, d]) } });
  const put = (id, over) => tracks.set(id, { id, category: 1, ...tracks.get(id), ...over });
  const fl = (callsign) => flightNamed(store, callsign);
  const warned = (re) => kit.logs.filter(([lvl, m]) => lvl === 'warn' && re.test(m));
  const later = (ms) => { kit.t.now += ms; kit.t.wall += ms; };
  /** tracks.js clear(): the picture is emptied and counted (a gRPC connect, a mission load). */
  const clear = () => { tracks.clear(); trackStore.clears += 1; };
  return { kit, store, feed, tracks, forgotten, put, gone: (id) => tracks.delete(id), clear, fl, warned, later };
}

const facts = (f, name) => [f.facts[name].state, f.facts[name].values];
const worldItems = (store, id) => store.items(id).filter(i => i.source === 'world');

test('binds by code (S5; Q35: the bound code; a ground vehicle is no candidate)', () => {
  const k = feedKit();
  ok(k.store, create('CD', 'VIPER11', { beacon: '4321' }));
  k.put('T1', { code: '4321' });
  k.put('T2', { code: '1200' });
  k.put('V1', { code: '4321', category: 3 });
  k.feed.tick();
  assert.equal(k.fl('VIPER11').bindings.track, 'T1');
  assert.equal(k.feed.handBound(k.fl('VIPER11').id), false);
  assert.equal(k.store.items().length, 1, 'a binding is no item (S5)');
  // the clearance's code binds, not the beacon (Q35): re-cleared to 0101 and still squawking 4321, T1 keeps the flight
  // (the binding follows its track); once another track, and only it, squawks 0101, the code found the aircraft
  const id = k.fl('VIPER11').id;
  ok(k.store, entry(k.store, 'CD', id, 'clearance', 'clear', { asFiled: true, code: '0101' }));
  k.feed.tick();
  assert.equal(k.fl('VIPER11').bindings.track, 'T1');
  k.put('T3', { code: '0101' });
  k.feed.tick();
  assert.equal(k.fl('VIPER11').bindings.track, 'T3');
  // a shared code binds nobody
  ok(k.store, create('CD', 'VIPER12', { beacon: '1200' }));
  k.feed.tick();
  assert.equal(k.fl('VIPER12').bindings.track, undefined);
});

test('two tracks one code: no binding, logged once (local; 5-3-4 a)', () => {
  const k = feedKit();
  ok(k.store, create('CD', 'VIPER11', { beacon: '4321' }));
  k.put('T1', { code: '4321' });
  k.put('T2', { code: '4321' });
  k.feed.tick();
  k.feed.tick();
  assert.equal(k.fl('VIPER11').bindings.track, undefined);
  assert.equal(k.warned(/two tracks squawk/).length, 1);
  k.gone('T2');
  k.feed.tick();
  assert.equal(k.fl('VIPER11').bindings.track, 'T1');
  assert.deepStrictEqual(k.forgotten, ['T2'], 'the view forgets a track that left');
});

test('R3a M4: several tracks on one code bind the one that leads their DCS group (H211 group; H207; local)', () => {
  const k = feedKit();
  ok(k.store, create('CD', 'VIPER11', { beacon: '4321' }));
  // a formation whose wingmen squawk the lead's code: the DCS group's lead is its live unit with the lowest number
  k.put('T2', { code: '4321', group: 7, numberInGroup: 2 });
  k.put('T1', { code: '4321', group: 7, numberInGroup: 1 });
  k.put('T3', { code: '4321', group: 7, numberInGroup: 3 });
  k.feed.tick();
  assert.equal(k.fl('VIPER11').bindings.track, 'T1');
  assert.equal(k.warned(/two tracks squawk/).length, 0);
  // the lead is not on the code (#1 squawks another): the lead of the group is none of the candidates, no binding
  ok(k.store, create('CD', 'VIPER21', { beacon: '5555' }));
  k.put('U1', { code: '1234', group: 8, numberInGroup: 1 });
  k.put('U2', { code: '5555', group: 8, numberInGroup: 2 });
  k.put('U3', { code: '5555', group: 8, numberInGroup: 3 });
  // the candidates span two groups, or one has no group: no group answer, no binding (never a first match)
  ok(k.store, create('CD', 'VIPER31', { beacon: '6666' }));
  k.put('W1', { code: '6666', group: 9, numberInGroup: 1 });
  k.put('X1', { code: '6666', group: 10, numberInGroup: 1 });
  ok(k.store, create('CD', 'VIPER41', { beacon: '7654' }));
  k.put('Y1', { code: '7654', group: 11, numberInGroup: 1 });
  k.put('Y2', { code: '7654' });
  k.feed.tick();
  for (const cs of ['VIPER21', 'VIPER31', 'VIPER41']) assert.equal(k.fl(cs).bindings.track, undefined, cs);
  assert.equal(k.warned(/two tracks squawk/).length, 3);
  // #1 of group 8 is shot down: #2 leads now (DCS: the group's first live unit)
  k.gone('U1');
  k.feed.tick();
  assert.equal(k.fl('VIPER21').bindings.track, 'U2');
  // the flight's own group binding names the group (S5: bindings.group), whatever other groups squawk the code
  ok(k.store, create('CD', 'VIPER51', { beacon: '0505' }));
  const id = k.fl('VIPER51').id;
  k.store.bind(id, { group: 12 });
  k.put('Z1', { code: '0505', group: 13, numberInGroup: 1 });
  k.put('Z2', { code: '0505', group: 12, numberInGroup: 1 });
  k.feed.tick();
  assert.equal(k.fl('VIPER51').bindings.track, 'Z2');
});

test('hand binding survives a code change (S5; Q37: one flight per track)', () => {
  const k = feedKit();
  ok(k.store, create('CD', 'VIPER11', { beacon: '4321' }));
  ok(k.store, create('CD', 'VIPER12', { beacon: '5555' }));
  ok(k.store, create('CD', 'VIPER13'));
  const [a, b, c] = ['VIPER11', 'VIPER12', 'VIPER13'].map(n => k.fl(n).id);
  k.put('T1', { code: '4321' });
  k.put('T5', { code: '5555' });
  k.put('T9', { code: '1200' });
  k.feed.tick();
  assert.equal(k.fl('VIPER12').bindings.track, 'T5');
  assert.equal(k.feed.bindByHand(a, 'T9'), true);
  assert.equal(k.feed.handBound(a), true);
  k.put('T9', { code: '0100' });
  k.feed.tick();
  assert.equal(k.fl('VIPER11').bindings.track, 'T9', 'kept whatever the code; never re-bound by code to T1');
  // a track hand-bound to another flight is refused; one bound by code is taken, and that flight unbinds
  assert.deepStrictEqual(k.feed.bindByHand(c, 'T9'), { refusal: 'BAD_ARGS', detail: 'bound to VIPER11' });
  assert.equal(k.feed.bindByHand(c, 'T5'), true);
  assert.equal(k.fl('VIPER12').bindings.track, undefined);
  assert.deepStrictEqual(k.fl('VIPER13').bindings, { track: 'T5', byHand: true }, 'the record says it is by hand (S5)');
  k.feed.tick();
  assert.equal(k.fl('VIPER12').bindings.track, undefined, 'the code does not take back a hand-bound track');
  assert.equal(k.fl('VIPER13').bindings.track, 'T5');
  assert.equal(k.feed.bindByHand(b, 'T77').refusal, 'BAD_ARGS');
  // the track store drops the track (its own 12 s silence): unbound at once, byHand with it; the code binds the flight
  // again in the next pass
  k.later(STALE_MS);
  k.gone('T9');
  k.feed.tick();
  assert.deepStrictEqual(k.fl('VIPER11').bindings, {});
  k.feed.tick();
  assert.deepStrictEqual(k.fl('VIPER11').bindings, { track: 'T1' });
  assert.equal(k.feed.handBound(a), false);
});

test('airborne event once (3-9-11; DES §5.2 "AIRBORNE E (track)")', () => {
  const k = feedKit();
  ok(k.store, create('CD', 'VIPER11', { beacon: '4321' }));
  const id = k.fl('VIPER11').id;
  k.put('T1', { code: '4321', airborne: false });
  k.feed.tick();
  assert.equal(worldItems(k.store, id).length, 0);
  k.put('T1', { airborne: true });
  k.feed.tick();
  k.feed.tick();
  const items = worldItems(k.store, id);
  assert.equal(items.length, 1);
  assert.deepStrictEqual(items[0].cause, { subjectId: id, fact: 'surface', kind: 'airborne' });
  assert.equal(k.fl('VIPER11').facts.surface.state, 'AIRBORNE');
});

test('landed full stop on the runway (3-10-5; Q36; 5-1-9 b terminates radar service)', () => {
  const k = feedKit();
  ok(k.store, create('CD', 'VIPER11', { beacon: '4321', airborne: true }));
  const id = k.fl('VIPER11').id;
  ok(k.store, entry(k.store, 'AP', id, 'radarId', 'identify'));
  k.put('T1', { code: '4321', airborne: false, runway: 'LTAG/23', gs: 45 });
  k.feed.tick();
  assert.equal(k.fl('VIPER11').facts.surface.state, 'AIRBORNE', 'a touch-and-go at 45 kt is not a landing (local)');
  k.put('T1', { gs: 39 });
  k.feed.tick();
  const f = k.fl('VIPER11');
  assert.deepStrictEqual([f.facts.surface.state, f.facts.surface.values.runwayEnd, f.facts.surface.values.landingType],
    ['LANDED', 'LTAG/23', 'FULL_STOP']);
  assert.equal(f.facts.radarId.state, 'TERMINATED');
  k.feed.tick();
  assert.equal(worldItems(k.store, id).length, 1);
});

test('7700 makes DISTRESS (10-2-5 e; the binding follows its track, 5-2-3)', () => {
  const k = feedKit();
  ok(k.store, create('CD', 'VIPER11', { beacon: '4321' }));
  k.put('T1', { code: '4321' });
  k.feed.tick();
  k.put('T1', { code: '7700' });
  k.feed.tick();
  k.feed.tick();
  const f = k.fl('VIPER11');
  assert.equal(f.bindings.track, 'T1');
  assert.deepStrictEqual(facts(f, 'emergency'), ['DISTRESS', { cause: '7700', declaredBy: 'transponder' }]);
  assert.equal(worldItems(k.store, f.id).length, 1);
  k.put('T1', { code: '7500' });
  k.feed.tick();
  assert.deepStrictEqual(facts(k.fl('VIPER11'), 'emergency'), ['DISTRESS', { cause: '7500', declaredBy: 'transponder' }]);
});

test('7600 makes frequency LOST (5-2-4, 2-1-17 c; H222)', () => {
  const k = feedKit();
  ok(k.store, create('CD', 'VIPER11', { beacon: '4321' }));
  k.put('T1', { code: '4321' });
  k.feed.tick();
  k.put('T1', { code: '7600' });
  k.feed.tick();
  k.feed.tick();
  const f = k.fl('VIPER11');
  assert.equal(f.facts.frequency.state, 'LOST');
  assert.equal(f.facts.emergency.state, 'NORMAL', '7600 is lost communications, not an emergency fact');
  assert.equal(worldItems(k.store, f.id).length, 1);
});

test('contact lost and regained (5-3-7 b; local re-correlation)', () => {
  const k = feedKit();
  ok(k.store, create('CD', 'VIPER11', { beacon: '4321', airborne: true }));
  const id = k.fl('VIPER11').id;
  k.put('T1', { code: '4321', airborne: true });
  k.feed.tick();
  ok(k.store, entry(k.store, 'AP', id, 'radarId', 'identify'));
  // the track store drops T1: lost in the same pass, while the flight is still bound, then unbound (one timer: the
  // store's 12 s)
  k.later(STALE_MS);
  k.gone('T1');
  const order = [];
  const { apply, bind } = k.store;
  k.store.apply = (input) => { order.push(`apply ${input.fact}.${input.kind}`); return apply(input); };
  k.store.bind = (fid, b) => { order.push(`bind ${JSON.stringify(b)}`); return bind(fid, b); };
  k.feed.tick();
  Object.assign(k.store, { apply, bind });
  assert.deepStrictEqual(order.slice(0, 2), ['apply radarId.lost', 'bind {"track":null,"byHand":null}']);
  assert.deepStrictEqual(facts(k.fl('VIPER11'), 'radarId'), ['CONTACT_LOST', { identifiedBy: 'AP' }]);
  assert.equal(k.fl('VIPER11').bindings.track, undefined);
  k.feed.tick();
  k.put('T2', { code: '4321', airborne: true });
  k.feed.tick();
  const f = k.fl('VIPER11');
  assert.equal(f.bindings.track, 'T2');
  assert.deepStrictEqual(facts(f, 'radarId'), ['IDENTIFIED', { identifiedBy: 'AP' }]);
  assert.deepStrictEqual(worldItems(k.store, id).map(i => i.cause.kind), ['lost', 'regained']);
});

test('void passed on the ground (4-3-4 f note), and not before the void time or once airborne', () => {
  const k = feedKit({ untowered: true });
  const voidAt = k.kit.t.now + 60000;
  for (const [cs, airborne] of [['VIPER11', false], ['VIPER12', true]]) {
    ok(k.store, create('CD', cs, { airborne }));
    if (!airborne) ok(k.store, entry(k.store, 'CD', k.fl(cs).id, 'clearance', 'clear', { asFiled: true, release: 'REL', voidAt }));
  }
  k.later(59999);
  k.feed.tick();
  assert.equal(k.fl('VIPER11').facts.clearance.state, 'RELEASED');
  k.later(1);
  k.feed.tick();
  k.feed.tick();
  assert.equal(k.fl('VIPER11').facts.clearance.state, 'VOID_PASSED');
  assert.equal(worldItems(k.store, k.fl('VIPER11').id).length, 1);
  assert.equal(k.warned(/world event refused/).length, 0);
});

test('no party for 60 s ends the flight, 59 s does not (DES §5.1; Q15 NO_PARTY; Q27 the dismissal counts)', () => {
  const k = feedKit({ outside: true });
  ok(k.store, create('CD', 'VIPER11'));
  ok(k.store, create('CD', 'VIPER12'));
  const [a, b] = ['VIPER11', 'VIPER12'].map(n => k.fl(n).id);
  // both released to the outside agency LSO (control NONE, H213); VIPER12 stays GC's through radar identification
  for (const id of [a, b]) ok(k.store, entry(k.store, 'CD', id, 'control', 'offer', { to: 'LSO' }));
  ok(k.store, entry(k.store, 'GC', b, 'radarId', 'identify'));
  assert.equal(k.fl('VIPER11').facts.control.state, 'NONE');
  k.feed.tick();
  k.later(NO_PARTY_MS - 1000);
  k.feed.tick();
  assert.equal(k.fl('VIPER11').life.state, 'ACTIVE', '59 s');
  k.later(1000);
  k.feed.tick();
  assert.deepStrictEqual(k.fl('VIPER11').life, { state: 'ENDED', reason: 'NO_PARTY' });
  assert.equal(k.fl('VIPER12').life.state, 'ACTIVE', 'GC is a party');
  // GC's Facility dismisses it (Q27: no holder, so it may): sixty seconds later the record ends
  assert.equal(k.store.view('INCIRLIK', b, { dismissed: true }), true);
  k.feed.tick();
  k.later(NO_PARTY_MS);
  k.feed.tick();
  assert.deepStrictEqual(k.fl('VIPER12').life, { state: 'ENDED', reason: 'NO_PARTY' });
});

test('R3a I2: a MARSA pair released outside ends NO_PARTY; its relation ends with it (DES §5.1, §5.4; narrows H259)', () => {
  const k = feedKit({ outside: true });
  for (const cs of ['VIPER11', 'VIPER12', 'SOLO1']) ok(k.store, create('CD', cs));
  const [a, b, s] = ['VIPER11', 'VIPER12', 'SOLO1'].map(n => k.fl(n).id);
  ok(k.store, { source: 'controller', hat: 'CD', sessionHats: ['CD'], subjectId: a, relation: 'marsa', kind: 'record', args: { flights: [b] } });
  const [rel] = Object.values(k.store.world().relations);
  for (const id of [a, b, s]) ok(k.store, entry(k.store, 'CD', id, 'control', 'offer', { to: 'LSO' }));
  assert.equal(k.fl('VIPER11').facts.control.state, 'NONE');
  k.feed.tick();
  k.later(NO_PARTY_MS);
  k.feed.tick();
  // only an open request or control held keeps a flight worked: a relation with no Position party is nobody's work
  for (const cs of ['VIPER11', 'VIPER12', 'SOLO1']) assert.deepStrictEqual(k.fl(cs).life, { state: 'ENDED', reason: 'NO_PARTY' }, cs);
  assert.notEqual(k.store.world().relations[rel.id].state, rel.state, 'the MARSA ended through onFlightEnded');
  assert.equal(k.store.apply(create('CD', 'VIPER11')).ok, true, 'the callsign is free again');
  assert.equal(k.warned(/world event refused/).length, 0);
});

test('R3a I2: an open request or control held keeps a flight worked, a relation alone does not (DES §5.1, §5.4)', () => {
  const k = feedKit({ outside: true });
  for (const cs of ['VIPER11', 'VIPER12']) ok(k.store, create('CD', cs));
  const [a, b] = ['VIPER11', 'VIPER12'].map(n => k.fl(n).id);
  // VIPER11 stays CD's (control held); VIPER12, released outside, is in a MARSA with it
  ok(k.store, { source: 'controller', hat: 'CD', sessionHats: ['CD'], subjectId: a, relation: 'marsa', kind: 'record', args: { flights: [b] } });
  ok(k.store, entry(k.store, 'CD', b, 'control', 'offer', { to: 'LSO' }));
  k.feed.tick();
  k.later(NO_PARTY_MS);
  k.feed.tick();
  assert.equal(k.fl('VIPER11').life.state, 'ACTIVE', 'control held');
  assert.deepStrictEqual(k.fl('VIPER12').life, { state: 'ENDED', reason: 'NO_PARTY' }, 'the MARSA with a worked flight is no work');
});

test('a trigger moves control on tick (AIRBORNE route: the accept came first, the track gets airborne; Q29)', () => {
  const k = feedKit();
  ok(k.store, create('CD', 'VIPER11', { beacon: '4321' }));
  const id = k.fl('VIPER11').id;
  const accept = (hat) => {
    const req = Object.values(k.store.world().requests).find(r => r.subjectId === id && r.state === 'OPEN' && r.to === hat);
    ok(k.store, { source: 'controller', hat, sessionHats: [hat], answer: 'grant', requestId: req.id, args: {} });
  };
  for (const [from, to] of [['CD', 'GC'], ['GC', 'LC'], ['LC', 'AP']]) {
    ok(k.store, entry(k.store, from, id, 'control', 'offer', { to }));
    accept(to);
  }
  assert.deepStrictEqual([k.fl('VIPER11').facts.control.state, k.fl('VIPER11').facts.control.values.trigger], ['TRANSFER_AGREED', 'AIRBORNE']);
  k.put('T1', { code: '4321', airborne: false });
  k.feed.tick();
  assert.equal(k.fl('VIPER11').facts.control.values.holder, 'LC');
  k.put('T1', { airborne: true });
  k.feed.tick();
  const f = k.fl('VIPER11');
  assert.deepStrictEqual([f.facts.control.state, f.facts.control.values.holder], ['HELD', 'AP']);
  const [item] = worldItems(k.store, id);
  assert.ok(item.changes.some(c => c.ref.fact === 'control' && c.to.state === 'HELD'), 'control moves in the airborne item');
});

test('a refused world event is logged once and not retried in a loop; the 1 Hz ticker', () => {
  const k = feedKit();
  ok(k.store, create('CD', 'VIPER11', { beacon: '4321' }));
  const id = k.fl('VIPER11').id;
  k.put('T1', { code: '4321' });
  k.feed.tick();
  // no shipped rule refuses the world's squawk, so the store's apply is wrapped to refuse it
  const realApply = k.store.apply;
  let calls = 0;
  k.store.apply = (input) => { calls += 1; return input.fact === 'emergency' ? { ok: false, refusal: { refusal: 'BAD_TRANSITION', detail: 'test' } } : realApply(input); };
  k.put('T1', { code: '7700' });
  for (let i = 0; i < 5; i += 1) k.feed.tick();
  assert.equal(k.warned(/world event refused/).length, 1);
  assert.equal(calls, 1);
  k.store.apply = realApply;
  k.put('T1', { code: '4321' });
  k.feed.tick();
  k.put('T1', { code: '7700' });
  k.feed.tick();
  assert.equal(k.fl('VIPER11').facts.emergency.state, 'DISTRESS', 'asked again once the event went away');
  assert.equal(worldItems(k.store, id).length, 1);
  assert.deepStrictEqual(Object.keys(flightRecheckTicker(k.feed)), ['name', 'periodMs', 'tick']);
  assert.equal(flightRecheckTicker(k.feed).name, 'flight-recheck');
  assert.equal(flightRecheckTicker(k.feed).periodMs, 1000);
});

test('R3a M6: a refused NO_PARTY end is asked again once one of the flight\'s facts changes (world-send.js)', () => {
  const k = feedKit({ outside: true });
  ok(k.store, create('CD', 'VIPER11', { beacon: '4321', airborne: true }));
  const id = k.fl('VIPER11').id;
  k.put('T1', { code: '4321', airborne: true });
  ok(k.store, entry(k.store, 'CD', id, 'control', 'offer', { to: 'LSO' }));
  k.feed.tick();
  const realApply = k.store.apply;
  let ends = 0;
  let refuseEnds = true;
  k.store.apply = (input) => {
    if (!input.end) return realApply(input);
    ends += 1;
    return refuseEnds ? { ok: false, refusal: { refusal: 'BAD_TRANSITION', detail: 'test' } } : realApply(input);
  };
  k.later(NO_PARTY_MS);
  for (let i = 0; i < 5; i += 1) { k.feed.tick(); k.later(1000); }
  assert.deepStrictEqual([ends, k.warned(/world event refused/).length], [1, 1], 'not retried in a loop while nothing changed');
  refuseEnds = false;
  k.put('T1', { code: '7700' });             // a fact of the flight changes (emergency, 10-2-5 e): the end is asked again
  k.feed.tick();
  k.store.apply = realApply;
  assert.equal(ends, 2);
  assert.deepStrictEqual(k.fl('VIPER11').life, { state: 'ENDED', reason: 'NO_PARTY' });
});

test('a restart keeps the bindings while the track store refills; a hand binding stays one (S5; Q37)', () => {
  const k = feedKit();
  ok(k.store, create('CD', 'VIPER11', { beacon: '4321' }));
  ok(k.store, create('CD', 'VIPER12', { beacon: '5555' }));
  const [a, b] = ['VIPER11', 'VIPER12'].map(n => k.fl(n).id);
  k.put('T1', { code: '4321' });
  k.put('T9', { code: '1200' });
  k.feed.tick();
  assert.equal(k.feed.bindByHand(b, 'T9'), true);
  ok(k.store, entry(k.store, 'AP', a, 'radarId', 'identify'));
  // the restart: a new store over the same files and a new feed over an empty picture
  const store = k.kit.make({ lookupsFor: () => fixtureLookups() });
  const tracks = new Map();
  const trackStore = { getAll: () => [...tracks.values()], get: (id) => tracks.get(String(id)) ?? null, clears: 0 };
  const views = new Map();
  const trackView = { trackOf: (t) => { const v = { trackId: t.id, code: t.code, airborne: false, groundSpeedKt: 0, onRunway: () => null };
    views.set(t.id, v); return v; }, viewOf: (id) => views.get(id) ?? null, forget: (id) => views.delete(id) };
  const feed = createWorldFeed({ store, trackStore, trackView, tracker: trackerOf(trackView, () => k.kit.t.wall), lookupsFor: () => fixtureLookups(), airspaces: NO_AIRSPACES, clock: { now: () => k.kit.t.now },
    wallClock: { now: () => k.kit.t.wall }, log: { warn: () => {} } });
  assert.deepStrictEqual(store.world().flights[b].bindings, { track: 'T9', byHand: true }, 'byHand read back from the file');
  feed.tick();
  k.later(STALE_MS - 1);
  feed.tick();
  tracks.set('T1', { id: 'T1', category: 1, code: '1200' });
  tracks.set('T9', { id: 'T9', category: 1, code: '0100' });
  tracks.set('T4', { id: 'T4', category: 1, code: '5555' });
  feed.tick();
  const w = store.world().flights;
  assert.deepStrictEqual([w[a].bindings.track, w[b].bindings.track], ['T1', 'T9'], 'kept through the refill window');
  assert.equal(w[a].facts.radarId.state, 'IDENTIFIED');
  assert.deepStrictEqual([feed.handBound(a), feed.handBound(b)], [false, true]);
  // a binding whose track never came back is gone once the store had its window: STALE_MS from the first pass that
  // had a track (R3a I3: the source's first update), not from the first pass
  ok(store, create('CD', 'VIPER13'));
  const c = flightNamed(store, 'VIPER13').id;
  store.bind(c, { track: 'T7' });
  k.later(1);
  feed.tick();
  assert.equal(store.world().flights[c].bindings.track, 'T7', 'DCS answered only now: its window has just begun');
  k.later(STALE_MS);
  feed.tick();
  assert.deepStrictEqual(store.world().flights[c].bindings, {});
});

test('bindings.byHand on the record: only true, only beside a track (S5; record-shape.js)', () => {
  const k = feedKit();
  ok(k.store, create('CD', 'VIPER11'));
  const id = k.fl('VIPER11').id;
  assert.equal(k.store.bind(id, { byHand: true }), false, 'no track: nothing is by hand');
  assert.throws(() => k.store.bind(id, { track: 'T1', byHand: 'yes' }), /byHand is only true/);
  assert.equal(k.store.bind(id, { track: 'T1', byHand: true }), true);
  assert.equal(k.store.bind(id, { track: null }), true);
  assert.deepStrictEqual(k.fl('VIPER11').bindings, {}, 'a hand binding goes with its track');
});

test('R3a I3: a track-store clear (gRPC connect, mission load) counts no silence until the picture refilled (S5; DES §5.9)', () => {
  const k = feedKit();
  ok(k.store, create('CD', 'VIPER11', { beacon: '4321', airborne: true }));
  ok(k.store, create('CD', 'COLT1', { rules: 'VFR', airborne: true }));
  ok(k.store, create('CD', 'VIPER12', { beacon: '5555', airborne: true }));
  const [a, c, d] = ['VIPER11', 'COLT1', 'VIPER12'].map(n => k.fl(n).id);
  k.put('T1', { code: '4321', airborne: true });
  k.put('T2', { code: '1200', airborne: true });
  k.put('T3', { code: '5555', airborne: true });
  k.feed.tick();
  ok(k.store, entry(k.store, 'AP', a, 'radarId', 'identify'));
  ok(k.store, entry(k.store, 'AP', d, 'radarId', 'identify'));
  assert.equal(k.feed.bindByHand(c, 'T2'), true);
  k.later(STALE_MS * 5);
  k.feed.tick();
  // the clear; DCS is slow to answer: two passes with an empty picture, then the same units come back but T3
  const saved = [...k.tracks.values()];
  k.clear();
  for (let i = 0; i < 3; i += 1) { k.later(STALE_MS); k.feed.tick(); }
  for (const t of saved.filter(t => t.id !== 'T3')) k.tracks.set(t.id, t);
  k.later(1000);
  k.feed.tick();
  const w = k.store.world().flights;
  assert.deepStrictEqual([w[a].bindings, w[c].bindings, w[d].bindings], [{ track: 'T1' }, { track: 'T2', byHand: true }, { track: 'T3' }]);
  assert.deepStrictEqual(worldItems(k.store, a).map(i => i.cause.kind), [], 'no lost/regained pair');
  // a track seen again since the clear and dropped by the store is gone at once (the store's own 12 s)
  k.gone('T1');
  k.later(1000);
  k.feed.tick();
  assert.deepStrictEqual(k.fl('VIPER11').bindings, {});
  assert.deepStrictEqual(worldItems(k.store, a).map(i => i.cause.kind), ['lost']);
  // T3 never came back: gone once the picture had STALE_MS from its first update since the clear
  k.later(STALE_MS - 2000);
  k.feed.tick();
  assert.equal(k.fl('VIPER12').bindings.track, 'T3', 'still refilling');
  k.later(1000);
  k.feed.tick();
  assert.deepStrictEqual(k.fl('VIPER12').bindings, {});
  assert.deepStrictEqual(facts(k.fl('VIPER12'), 'radarId'), ['CONTACT_LOST', { identifiedBy: 'AP' }]);
  assert.deepStrictEqual(k.fl('COLT1').bindings, { track: 'T2', byHand: true }, 'the hand binding stays one');
});
