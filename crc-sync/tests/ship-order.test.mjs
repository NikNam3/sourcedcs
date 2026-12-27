// Who steers a ship and how her escorts stand (facts shipOrder and ownFormations; state page H and F, ADR 0224).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { shipKit, steeredFile, carrierFile, STEERING, SHIP } from './helpers/ship-kit.mjs';
import { storeKit, directoryOf, entry, ok as stored } from './helpers/flight-store-kit.mjs';
import { fixtureLookups } from './helpers/flight-lookups.mjs';
import { shipMembers } from './helpers/ship-kit.mjs';

const require = createRequire(import.meta.url);
const { placesOf } = require('../src/flight/ship/formations.js');
const shipOrder = require('../src/flight/facts/place/ship-order.js');
const ownFormations = require('../src/flight/facts/place/own-formations.js');
const { suggestFor } = require('../src/flight/suggest/index.js');

const BRIDGE = 'CV_BRIDGE';
const PRIFLY = 'CV_PRIFLY';

function kit({ file = steeredFile(), doing = { courseDeg: 95.4, kt: 14.8 } } = {}) {
  const k = shipKit({ files: [file] });
  k.lookups.shipPosition = () => (doing === null ? null : { lat: 35, lon: 34.8, ...doing });
  k.order = (kind, args, hat = BRIDGE) => k.as(hat, SHIP, 'shipOrder', kind, args);
  k.own = (kind, args) => k.as(BRIDGE, SHIP, 'ownFormations', kind, args);
  k.now2 = () => k.fact(SHIP, 'shipOrder');
  k.places = () => placesOf(k.world(), SHIP, file.ships[SHIP].steering);
  return k;
}
const ok = (out) => { assert.equal(out.refusal, undefined, `${JSON.stringify(out.refusal)} ${out.detail ?? ''}`); return out; };
const hand = (k) => [k.now2().state, k.now2().values.courseDeg, k.now2().values.kt, k.now2().values.why];

test('BRIDGE takes her, changes one half, and gives her back', () => {
  const k = kit();
  ok(k.order('take', { courseDeg: 20, kt: 18 }));
  assert.deepEqual(hand(k), ['MANUAL', 20, 18, 'HAND']);
  ok(k.order('take', { kt: 10 }));
  assert.deepEqual(hand(k), ['MANUAL', 20, 10, 'HAND']);
  ok(k.order('release'));
  assert.deepEqual(hand(k), ['TRACK_CONTROL', null, null, null]);
  assert.equal(k.order('release').refusal, 'BAD_TRANSITION');
  assert.equal(k.order('take', { courseDeg: 20 }, PRIFLY).refusal, 'NOT_WRITER');
});

test('the half that is not said is what she does now; with nothing known both must be said', () => {
  const k = kit();
  ok(k.order('take', { courseDeg: 200 }));
  assert.deepEqual(hand(k), ['MANUAL', 200, 14.8, 'HAND']);
  const slow = kit({ doing: { courseDeg: 95, kt: 1.2 } });
  ok(slow.order('take', { courseDeg: 200 }));
  assert.equal(slow.now2().values.kt, 5);
  const blind = kit({ doing: null });
  assert.equal(blind.order('take', { courseDeg: 200 }).refusal, 'BAD_ARGS');
  ok(blind.order('take', { courseDeg: 200, kt: 12 }));
});

test('no course and no speed that is none', () => {
  const k = kit();
  for (const args of [{}, { courseDeg: 361 }, { courseDeg: '020' }, { kt: 4 }, { kt: 31 }, { kt: 12, confirmed: false }]) assert.equal(k.order('take', args).refusal, 'BAD_ARGS', JSON.stringify(args));
});

test('a second click with the deck open, or with a jet on its way down', () => {
  const k = kit();
  ok(k.as(BRIDGE, SHIP, 'airPlan', 'add', { kind: 'RECOVERY' }));
  ok(k.event(SHIP, 'airPlan', 'open', { window: 'W1' }));
  ok(k.order('take', { courseDeg: 20 }));
  ok(k.order('release'));
  ok(k.as(PRIFLY, SHIP, 'landingArea', 'prepare'));
  ok(k.as(PRIFLY, SHIP, 'landingArea', 'ready'));
  assert.equal(k.order('take', { courseDeg: 20 }).refusal, 'DECK_IN_USE');
  ok(k.order('take', { courseDeg: 20, confirmed: true }));
});

test('the system takes her, BRIDGE may change it, and only the system or BRIDGE gives her back', () => {
  const k = kit();
  ok(k.event(SHIP, 'shipOrder', 'lose', { why: 'EDGE', courseDeg: 31.5, kt: 12 }));
  assert.deepEqual(hand(k), ['MANUAL', 31.5, 12, 'EDGE']);
  assert.equal(k.event(SHIP, 'shipOrder', 'lose', { why: 'NO_WAY', courseDeg: 1, kt: 12 }).refusal, 'BAD_TRANSITION');
  ok(k.event(SHIP, 'shipOrder', 'resume'));
  ok(k.event(SHIP, 'shipOrder', 'lose', { why: 'NO_WAY', courseDeg: 31.5, kt: 0 }));
  ok(k.order('take', { courseDeg: 90 }));
  assert.deepEqual(hand(k), ['MANUAL', 90, 5, 'HAND']);
  assert.equal(k.order('lose', { why: 'EDGE', courseDeg: 1, kt: 12 }).refusal, 'NOT_WRITER');
});

test('a ship without `steering` is steered by nobody', () => {
  const k = kit({ file: carrierFile() });
  for (const [kind, args] of [['take', { courseDeg: 20, kt: 18 }], ['form', { name: 'OPS' }], ['guard', { escort: null }]]) assert.equal(k.order(kind, args).refusal, 'SHIP_NOT_STEERED', kind);
  assert.equal(k.own('save', { name: 'NIGHT' }).refusal, 'SHIP_NOT_STEERED');
});

test('the usual formation, another one, one ship moved', () => {
  const k = kit();
  assert.deepEqual(k.places().DDG1, { bearingDeg: 147, nm: 6, from: 'AXIS' });
  ok(k.order('form', { name: 'COLUMN' }));
  assert.deepEqual([k.places().DDG1.bearingDeg, k.now2().values.formation], [180, 'COLUMN']);
  ok(k.order('stations', { stations: { DDG1: [90, 4] } }));
  assert.deepEqual([k.places().DDG1.bearingDeg, k.places().DDG2.bearingDeg, k.now2().values.formation], [90, 180, null]);
  assert.equal(k.order('form', { name: 'WEDGE' }).refusal, 'BAD_ARGS');
  for (const stations of [{}, null, { DDG9: [90, 4] }]) assert.equal(k.order('stations', { stations }).refusal, 'BAD_ARGS');
});

test('no station too near, too far or on another ship', () => {
  const k = kit();
  for (const at of [[90, 0.9], [90, 10.1], [361, 4], [271, 4.2], [90]]) assert.equal(k.order('stations', { stations: { DDG1: at } }).refusal, 'STATION_TOO_NEAR', JSON.stringify(at));
  ok(k.order('stations', { stations: { DDG1: [271, 3.7] } }));
});

test('the plane guard is right astern of her heading; its own station is free until it goes back', () => {
  const k = kit();
  ok(k.order('guard', { escort: 'DDG1' }));
  assert.deepEqual(k.places().DDG1, { bearingDeg: 165, nm: 0.55, from: 'HEADING' });
  assert.equal(k.order('guard', { escort: 'DDG1' }).refusal, 'BAD_TRANSITION');
  ok(k.order('stations', { stations: { DDG2: [147, 6] } }));
  assert.equal(k.order('guard', { escort: null }).refusal, 'STATION_TOO_NEAR');
  assert.equal(k.order('guard', { escort: 'CG1' }).refusal, 'STATION_TOO_NEAR', 'DDG1 has nowhere to go');
  ok(k.order('stations', { stations: { DDG1: [40, 5] } }));
  assert.equal(k.now2().values.guard, null, 'a station given to the guard ends its guard');
  assert.equal(k.order('guard', { escort: 'DDG9' }).refusal, 'BAD_ARGS');
});

test('a formation is kept as it stands, sailed again, replaced, deleted', () => {
  const k = kit();
  ok(k.order('stations', { stations: { DDG1: [90, 4] } }));
  ok(k.own('save', { name: 'NIGHT' }));
  ok(k.order('form', { name: 'OPS' }));
  ok(k.order('form', { name: 'NIGHT' }));
  assert.equal(k.places().DDG1.bearingDeg, 90);
  ok(k.own('save', { name: 'NIGHT', stations: STEERING.formations.COLUMN }));
  assert.equal(k.places().DDG1.bearingDeg, 90, 'what is ordered stands until it is ordered again');
  ok(k.own('drop', { name: 'NIGHT' }));
  assert.equal(k.order('form', { name: 'NIGHT' }).refusal, 'BAD_ARGS');
  for (const [kind, args] of [['drop', { name: 'NIGHT' }], ['save', { name: 'OPS' }], ['save', { name: 'night' }], ['save', { name: 'N', stations: { DDG1: [90, 4] } }]]) assert.equal(k.own(kind, args).refusal, 'BAD_ARGS', JSON.stringify(args));
});

test('on the store: a restart keeps everything, a new mission only the kept formations; undo', () => {
  const directory = directoryOf(['carrier']);
  const members = { ...shipMembers(directory, () => 'STEADY'), steeringOf: () => structuredClone(STEERING) };
  const s = storeKit({ directory, now: 0 });
  const boot = () => s.make({ lookupsFor: () => fixtureLookups(members) });
  let store = boot();
  const as = (fact, kind, args) => stored(store, entry(store, BRIDGE, SHIP, fact, kind, args));
  const facts = () => store.world().places[SHIP].facts;
  as('shipOrder', 'take', { courseDeg: 20, kt: 18 });
  as('shipOrder', 'form', { name: 'COLUMN' });
  as('ownFormations', 'save', { name: 'NIGHT' });
  const before = structuredClone(facts());
  store = boot();
  assert.deepEqual(facts(), before);
  as('shipOrder', 'take', { courseDeg: 90 });
  assert.equal(store.undo(BRIDGE, [BRIDGE], SHIP).refusal, undefined);
  assert.equal(facts().shipOrder.values.courseDeg, 20);
  store.resetForMission('M2');
  assert.deepEqual([facts().shipOrder.state, facts().shipOrder.values.stations, Object.keys(facts().ownFormations.values.saved)], ['TRACK_CONTROL', null, ['NIGHT']]);
});

test('what is stored is checked', () => {
  const v = shipOrder.initial().values;
  const wrong = [['MANUAL', {}], ['TRACK_CONTROL', { courseDeg: 20 }], ['TRACK_CONTROL', { formation: 'OPS' }], ['TRACK_CONTROL', { guard: 'x y' }], ['TRACK_CONTROL', { stations: { DDG1: [90, 90] } }], ['TRACK_CONTROL', { more: 1 }]];
  for (const [state, more] of wrong) assert.ok(shipOrder.persist.check({ state, values: { ...v, ...more } }), JSON.stringify(more));
  assert.equal(shipOrder.persist.check({ state: 'TRACK_CONTROL', values: v }), null);
  for (const saved of [null, { night: {} }, { NIGHT: { DDG1: [0, 0] } }]) assert.ok(ownFormations.persist.check({ values: { saved } }), JSON.stringify(saved));
});

test('the words she is offered', () => {
  const k = kit();
  const offered = () => suggestFor(k.world(), SHIP, BRIDGE, [BRIDGE], k.ctx()).map(x => x.text).filter(t => /HELM|FORM|STN|GUARD|SAVE/.test(t));
  assert.deepEqual(offered(), ['HELM ', 'FORM COLUMN', 'STN CG1 ', 'STN DDG1 ', 'STN DDG2 ', 'GUARD CG1', 'GUARD DDG1', 'GUARD DDG2', 'SAVE ']);
  ok(k.type(BRIDGE, SHIP, 'HELM 020/18')); ok(k.type(BRIDGE, SHIP, 'GUARD DDG1')); ok(k.type(BRIDGE, SHIP, 'SAVE NIGHT'));
  assert.deepEqual(hand(k), ['MANUAL', 20, 18, 'HAND']);
  assert.ok(['X HELM', 'FORM NIGHT', 'X GUARD', 'X SAVE NIGHT'].every(t => offered().includes(t)), offered().join());
  for (const text of ['HELM', 'HELM /', 'HELM 20', 'HELM 020/18 NOW', 'STN DDG1', 'STN DDG1 90/4', 'FORM', 'GUARD', 'SAVE']) assert.ok(k.type(BRIDGE, SHIP, text).refusal, text);
});
