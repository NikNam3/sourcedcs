// What the records say of a recovery tanker: how many a recovery gets, the tanker's fact, who refuels from whom (state page machines G and T; docs/adr/0225).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { shipKit, tankerFile, twoShips, carrierFile, SHIP } from './helpers/ship-kit.mjs';

const require = createRequire(import.meta.url);
const { tankersDue, tankersOf, openTankings } = require('../src/flight/ship/tankers.js');
const { suggestFor } = require('../src/flight/suggest/index.js');

const MIN = 60_000;
const [BRIDGE, DEP, STRIKE, PRIFLY] = ['CV_BRIDGE', 'CV_DEP', 'CV_STRIKE', 'CV_PRIFLY'];
const ok = (out) => { assert.ok(!out.refusal, JSON.stringify(out)); return out; };
const windows = (k) => k.fact(SHIP, 'airPlan').values.windows;

/** A tanker MAULER61 in the air and a jet ROMAN11, both of the ship; `to` minutes to the deck. */
function twoUp({ report = { fuelLb: 14_000, giveLb: 6000 }, minutes = 12, files = [tankerFile()] } = {}) {
  const k = shipKit({ files, minutesToDeck: () => minutes });
  const tankerFlight = k.fly('MAULER61', { track: 61 });
  const tanker = k.jet({ side: '727', type: 'S-3B Tanker', unit: 61, flightId: tankerFlight });
  const jetFlight = k.fly('ROMAN11', { track: 11 });
  const jet = k.jet({ side: '405', unit: 11, flightId: jetFlight });
  ok(k.event(tanker, 'tanker', 'assign', { window: 'W1' }));
  if (report) { ok(k.event(tanker, 'tanker', 'report', report)); ok(k.event(tanker, 'tanker', 'sweet')); }
  return { k, tanker, jet, tankerFlight, jetFlight, now: () => Object.values(k.world().relations).filter(r => r.kind === 'tanking') };
}
const type = (k, hat, id, ...texts) => texts.forEach(t => ok(k.type(hat, id, t)));

test('a recovery gets one tanker where the ship has any, a launch none, and BRIDGE says how many', () => {
  const k = shipKit({ files: [tankerFile()] });
  type(k, BRIDGE, SHIP, 'WIN LAUNCH 0010', 'WIN RECOVERY 0100', 'WIN RECOVERY 0200 T2');
  assert.deepEqual(windows(k).map(w => w.tankers), [0, 1, 2]);
  type(k, BRIDGE, SHIP, 'CHG W2 T0');
  assert.deepEqual(windows(k).map(w => w.tankers), [0, 0, 2]);
  assert.equal(k.type(BRIDGE, SHIP, 'CHG W2 T3').refusal, 'BAD_ARGS', 'the file has two');
  assert.equal(k.type(BRIDGE, SHIP, 'WIN LAUNCH 0300 T1').refusal, 'BAD_ARGS', 'nobody lands');
  const none = shipKit({ files: [carrierFile()] });
  type(none, BRIDGE, SHIP, 'WIN RECOVERY');
  assert.equal(windows(none)[0].tankers, 0);
  assert.equal(none.type(BRIDGE, SHIP, 'WIN RECOVERY T1').refusal, 'BAD_ARGS');
});

test('the count may change while the recovery runs, and never moves it', () => {
  const k = shipKit({ files: [tankerFile()] });
  type(k, BRIDGE, SHIP, 'WIN RECOVERY');
  ok(k.event(SHIP, 'airPlan', 'lock', { window: 'W1' }));
  ok(k.event(SHIP, 'airPlan', 'open', { window: 'W1' }));
  const [before] = windows(k);
  type(k, BRIDGE, SHIP, 'CHG W1 T0');
  assert.deepEqual(windows(k)[0], { ...before, tankers: 0 });
});

test('a tanker launches in the last window for a launch before its recovery; a window for both launches its own', () => {
  const k = shipKit({ files: [tankerFile()] });
  const due = () => tankersDue(k.world(), SHIP).map(d => [d.window.id, d.launch?.id ?? null]);
  type(k, BRIDGE, SHIP, 'WIN LAUNCH 0010', 'WIN LAUNCH 0040', 'WIN RECOVERY 0100', 'WIN BOTH 0200', 'WIN RECOVERY 0300 T0');
  assert.deepEqual(due(), [['W3', 'W2'], ['W4', 'W4']]);
  type(k, BRIDGE, SHIP, 'X WIN W1', 'X WIN W2');
  assert.deepEqual(due(), [['W3', null], ['W4', 'W4']], 'no launch before it: none can go');
});

test('sweet, sour, and what it can give', () => {
  const { k, tanker, now, jetFlight } = twoUp();
  assert.deepEqual(k.fact(tanker, 'tanker').values, { window: 'W1', fuelLb: 14_000, giveLb: 6000 });
  assert.deepEqual(tankersOf(k.world(), SHIP).map(a => a.id), [tanker]);
  type(k, DEP, jetFlight, 'TKR MAULER61');
  assert.equal(k.type(PRIFLY, tanker, 'SOUR').refusal, 'NOT_WRITER');
  type(k, DEP, tanker, 'SOUR');
  assert.equal(k.fact(tanker, 'tanker').state, 'SOUR');
  assert.deepEqual(now().map(r => r.state), ['ENDED'], 'nobody is sent to it any more');
  assert.equal(k.type(DEP, jetFlight, 'TKR MAULER61').refusal, 'TANKER_NOT_SWEET');
  assert.equal(k.type(DEP, tanker, 'SOUR').refusal, 'BAD_TRANSITION');
});

test('a jet that is no tanker is never SOUR, and none is assigned twice', () => {
  const { k, tanker, jet } = twoUp({ report: null });
  assert.equal(k.type(DEP, jet, 'SOUR').refusal, 'BAD_TRANSITION');
  assert.equal(k.event(tanker, 'tanker', 'assign', { window: 'W2' }).refusal, 'BAD_TRANSITION');
  ok(k.event(tanker, 'tanker', 'serve', { window: 'W2' }));
  assert.deepEqual([k.fact(tanker, 'tanker').state, k.fact(tanker, 'tanker').values.window], ['UNCHECKED', 'W2']);
});

test('sent, on the hose, off it: the whole of machine T', () => {
  const { k, jetFlight, tankerFlight, now } = twoUp();
  type(k, DEP, jetFlight, 'TKR MAULER61');
  const [r] = now();
  assert.deepEqual([r.state, r.parties, r.values], ['SENT', [{ role: 'receiver', flightId: jetFlight }, { role: 'tanker', flightId: tankerFlight }], { gaveLb: null }]);
  const world = (kind, args = {}) => k.apply({ source: 'world', subjectId: jetFlight, relation: 'tanking', relationId: r.id, kind, args });
  assert.equal(world('off', { gaveLb: 2000 }).refusal, 'BAD_TRANSITION');
  ok(world('contact'));
  assert.equal(k.type(DEP, jetFlight, 'X TKR').refusal, 'BAD_TRANSITION', 'it is on the hose');
  ok(world('off', { gaveLb: 2000 }));
  assert.deepEqual([now()[0].state, now()[0].values.gaveLb], ['ENDED', 2000]);
  assert.deepEqual(openTankings(k.world()), []);
  type(k, DEP, jetFlight, 'TKR MAULER61', 'X TKR');
  assert.deepEqual(now().map(x => x.state), ['ENDED', 'ENDED']);
  assert.equal(k.type(DEP, jetFlight, 'X TKR').refusal, 'UNKNOWN_SUBJECT');
});

test('only DEPARTURE of the tanker\'s own ship sends', () => {
  const { k, jetFlight } = twoUp({ files: [tankerFile(), twoShips()[1]] });
  for (const hat of [STRIKE, BRIDGE, 'CV_DEP_71']) assert.equal(k.type(hat, jetFlight, 'TKR MAULER61').refusal, 'NOT_WRITER', hat);
  type(k, DEP, jetFlight, 'TKR MAULER61');
});

test('not to a tanker that is empty, unchecked, no tanker, or the jet itself', () => {
  const empty = twoUp({ report: { fuelLb: 8000, giveLb: 0 } });
  assert.equal(empty.k.type(DEP, empty.jetFlight, 'TKR MAULER61').refusal, 'TANKER_EMPTY');
  const early = twoUp({ report: null });
  assert.equal(early.k.type(DEP, early.jetFlight, 'TKR MAULER61').refusal, 'TANKER_NOT_SWEET');
  const { k, jetFlight, tankerFlight } = twoUp();
  assert.equal(k.type(DEP, tankerFlight, 'TKR ROMAN11').refusal, 'TANKER_NOT_SWEET', 'no tanker');
  assert.equal(k.type(DEP, tankerFlight, 'TKR MAULER61').refusal, 'BAD_ARGS');
  assert.equal(k.type(DEP, jetFlight, 'TKR').refusal, 'BAD_ARGS');
});

test('another tanker takes the place of the first, but not while it is on the hose', () => {
  const { k, jetFlight, now } = twoUp();
  const flight = k.fly('MAULER62', { track: 62 });
  const second = k.jet({ side: '728', unit: 62, flightId: flight });
  for (const [kind, args] of [['assign', { window: 'W1' }], ['report', { fuelLb: 14_000, giveLb: 6000 }], ['sweet', {}]]) ok(k.event(second, 'tanker', kind, args));
  type(k, DEP, jetFlight, 'TKR MAULER61', 'TKR MAULER62');
  assert.deepEqual(now().map(r => r.state), ['ENDED', 'SENT']);
  ok(k.apply({ source: 'world', subjectId: jetFlight, relation: 'tanking', relationId: now()[1].id, kind: 'contact', args: {} }));
  assert.equal(k.type(DEP, jetFlight, 'TKR MAULER61').refusal, 'BAD_TRANSITION');
});

test('the hawk: a jet on its way down, eight minutes from the deck or more', () => {
  for (const [minutes, refusal] of [[8, undefined], [7.9, 'HAWK_TOO_LATE'], [null, 'HAWK_TOO_LATE']]) {
    const { k, jet, jetFlight, now } = twoUp({ minutes });
    assert.equal(k.type(DEP, jetFlight, 'HAWK MAULER61').refusal, 'BAD_TRANSITION', 'it is not on its way down');
    ok(k.event(jet, 'recovery', 'seen'));
    assert.equal(k.type(DEP, jetFlight, 'HAWK MAULER61').refusal, refusal, `${minutes}`);
    if (!refusal) assert.deepEqual(now().map(r => r.state), ['HAWKED']);
  }
});

test('a jet that was sent can be hawked, and one tanker hawks one jet', () => {
  const { k, jet, jetFlight, now } = twoUp();
  ok(k.event(jet, 'recovery', 'seen'));
  type(k, DEP, jetFlight, 'TKR MAULER61', 'HAWK MAULER61');
  assert.deepEqual(now().map(r => r.state), ['HAWKED']);
  const other = k.fly('ROMAN12', { track: 12 });
  ok(k.event(k.jet({ side: '406', unit: 12, flightId: other }), 'recovery', 'seen'));
  assert.equal(k.type(DEP, other, 'HAWK MAULER61').refusal, 'BAD_TRANSITION');
  type(k, DEP, other, 'TKR MAULER61');
  assert.equal(openTankings(k.world()).length, 2, 'a second one waits for it');
});

test('it is over when the jet lands, to stay or to go again, and when the tanker is gone', () => {
  for (const again of [false, true]) {
    const { k, jet, jetFlight, now } = twoUp();
    ok(k.event(jet, 'recovery', 'seen'));
    type(k, DEP, jetFlight, 'TKR MAULER61');
    if (again) type(k, PRIFLY, jet, 'AGAIN');
    ok(k.apply({ source: 'world', end: { subjectId: jet, reason: 'ABOARD' } }));
    assert.deepEqual(now().map(r => r.state), ['ENDED'], `again ${again}`);
  }
  const { k, tanker, jetFlight, now } = twoUp();
  type(k, DEP, jetFlight, 'TKR MAULER61');
  ok(k.apply({ source: 'world', end: { subjectId: tanker, reason: 'GONE' } }));
  assert.deepEqual(now().map(r => r.state), ['ENDED']);
});

test('the words valid now', () => {
  const { k, tanker, jet, jetFlight } = twoUp();
  const words = (id, hat = DEP) => suggestFor(k.world(), id, hat, [hat], k.ctx()).map(s => s.text);
  assert.ok(words(jetFlight).includes('TKR MAULER61'));
  assert.ok(!words(jetFlight).includes('HAWK MAULER61') && !words(jetFlight).includes('X TKR'));
  assert.ok(words(tanker).includes('SOUR') && !words(jet).includes('SOUR'));
  assert.ok(!words(jetFlight, STRIKE).includes('TKR MAULER61'));
  ok(k.event(jet, 'recovery', 'seen'));
  type(k, DEP, jetFlight, 'TKR MAULER61');
  assert.ok(words(jetFlight).includes('X TKR') && words(jetFlight).includes('HAWK MAULER61'));
  assert.ok(words(SHIP, BRIDGE).length > 0);
});
