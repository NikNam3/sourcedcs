// The tracker's pure parts (src/flight-runtime/tracker/; docs/adr/0213): where a track is taken to be, which return is its next
// one, how it ages, and what the radars of a Facility have.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { predicted, searchM } = require('../src/flight-runtime/tracker/predict.js');
const { correlate } = require('../src/flight-runtime/tracker/correlate.js');
const { stateAt } = require('../src/flight-runtime/tracker/coast.js');
const { createRadarReturns } = require('../src/flight-runtime/tracker/returns.js');
const { createWhoseRadars } = require('../src/flight-runtime/tracker/whose-radars.js');
const { loadTrackerSettings } = require('../src/flight-runtime/tracker/settings.js');
const { haversineM } = require('../src/geo.js');

const SETTINGS = loadTrackerSettings();
const NM = 1 / 60; // of latitude, in degrees
const NONE_TAKEN = new Map();

const track = (id, over = {}) => ({ id, place: { lat: 37, lon: 35 }, ageMs: 3000, code: null, target: null, contacts: [], ...over });
const contact = (id, nm, over = {}) => ({ id, lat: 37 + nm * NM, lon: 35, code: null, heldBy: null, ...over });

test('a track moves on along its last course at its last speed, and stands without one', () => {
  const place = { lat: 37, lon: 35, courseDeg: 90, groundSpeedKt: 360 };
  const at = predicted(place, 10_000);
  assert.ok(Math.abs(haversineM(37, 35, at.lat, at.lon) - 1852) < 5, '360 kt is a mile in ten seconds');
  assert.ok(at.lon > 35);
  assert.deepEqual(predicted({ ...place, courseDeg: null }, 10_000), { lat: 37, lon: 35 });
});

test('the search grows with the time since the last return, up to its most', () => {
  assert.ok(searchM(3000, SETTINGS) > searchM(1000, SETTINGS));
  assert.equal(searchM(60_000, SETTINGS), SETTINGS.searchMaxNm * 1852);
});

test('without a code the nearest return is the next one, whichever aircraft it is', () => {
  const contacts = [contact('T1', 0.3), contact('T2', 0.1)];
  assert.deepEqual([...correlate([track('f1', { target: 'T1', contacts })], NONE_TAKEN, SETTINGS)], [['f1', 'T2']]);
});

test('the code a track had wins over a nearer return', () => {
  const contacts = [contact('T1', 0.3, { code: '4321' }), contact('T2', 0.05)];
  assert.deepEqual([...correlate([track('f1', { code: '4321', contacts })], NONE_TAKEN, SETTINGS)], [['f1', 'T1']]);
});

test('each return is one track\'s: two tracks take two returns, the surer pair first', () => {
  const contacts = [contact('T1', 0), contact('T2', 0.2)];
  const near = track('f1', { contacts });
  const nearer = track('f2', { place: { lat: 37 + 0.01 * NM, lon: 35 }, contacts });
  assert.deepEqual([...correlate([near, nearer], NONE_TAKEN, SETTINGS)].sort(), [['f1', 'T1'], ['f2', 'T2']]);
});

test('no return: too far, another track\'s, or squawking another flight\'s own code', () => {
  const found = (contacts, taken = NONE_TAKEN) => correlate([track('f1', { target: 'T1', contacts })], taken, SETTINGS).size;
  assert.equal(found([contact('T2', 5)]), 0);
  assert.equal(found([contact('T2', 0.1)], new Map([['T2', 'f9']])), 0);
  assert.equal(found([contact('T2', 0.1, { code: '5555', heldBy: 'f9' })]), 0);
  assert.equal(found([contact('T1', 0.1, { code: '5555', heldBy: 'f9' })]), 1, 'its own target keeps it: a hand binding');
});

test('a track never seen takes its own target alone', () => {
  const contacts = [contact('T1', 40), contact('T2', 0)];
  assert.deepEqual([...correlate([track('f1', { place: null, target: 'T1', contacts })], NONE_TAKEN, SETTINGS)], [['f1', 'T1']]);
});

test('TRACKED, CST after two sweeps, LIST after 30 s, OVER after 5 min', () => {
  const at = (ms, sweepMs = 3000) => stateAt(ms, sweepMs, SETTINGS);
  assert.deepEqual([at(6000), at(6001), at(30_000), at(30_001), at(300_000), at(300_001)], ['TRACKED', 'CST', 'CST', 'LIST', 'LIST', 'OVER']);
  assert.equal(at(24_000, 12_000), 'TRACKED', 'a Center\'s slow radar');
});

test('the returns of a Facility are its own radars\' alone, each contact\'s newest', () => {
  const radars = { A: [{ id: 'r1', sweepMs: 2000, caps: { ssr: true } }, { id: 'r2', sweepMs: 12_000, caps: { ssr: false } }], B: [{ id: 'r3', sweepMs: 1000, caps: {} }], C: [] };
  const lit = new Map([['1', new Map([['r1', 100], ['r2', 300], ['r3', 900]])], ['2', new Map([['r3', 500]])]]);
  const returns = createRadarReturns({ illuminated: () => lit, facilityRadars: (f) => radars[f], now: () => 1000 });
  const a = returns.of(['A']);
  assert.deepEqual([...a.contacts], [['1', { at: 300, sweepMs: 12_000, ssr: true }]]);
  assert.equal(a.sweepMs, 12_000);
  assert.deepEqual([...returns.of(['B']).contacts.keys()], ['1', '2']);
  assert.equal(returns.of(['C']), null, 'no radar there');
  assert.equal(returns.of([]), null);
});

test('whose radars: the Facility that has the flight and the one it is offered to, where somebody works', () => {
  const directory = { facilityOf: (p) => p[0], positionsOf: (f) => [`${f}1`, `${f}2`] };
  const staffed = new Set(['A2', 'B1']);
  const hats = { A1: ['A1', 'A2'] };
  const whose = createWhoseRadars({ directory, staffed: (p) => staffed.has(p), holderHats: (p) => hats[p] ?? [] });
  const flight = (values, state = 'HELD') => ({ id: 'f1', life: { state: 'ACTIVE' }, facts: { control: { state, values } } });
  const offer = { id: 'r1', subjectId: 'f1', fact: 'control', transition: { kind: 'agree' }, state: 'OPEN', to: 'B1' };
  assert.deepEqual(whose({ requests: {} }, flight({ holder: 'A1' })), ['A']);
  assert.deepEqual(whose({ requests: { r1: offer } }, flight({ holder: 'A1' })), ['A', 'B']);
  assert.deepEqual(whose({ requests: {} }, flight({ holder: null }, 'NONE')), [], 'nobody has it');
  assert.deepEqual(whose({ requests: { r1: offer } }, flight({ holder: 'C1' })), [], 'nobody works there: no radar is looked at');
  hats.A1 = ['D1', 'A1'];
  assert.deepEqual(whose({ requests: {} }, flight({ holder: 'A1' })), ['A', 'D'], 'one controller at two Facilities sees with the radars of both');
});
