// The published points crc-sync knows (docs/adr/0193): the SOT's points.published, followed and kept in memory, and the point
// index they go into. The names and places are invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import crcLog from '../src/log.js';
import { fakeSot } from './helpers/fake-sot.mjs';
const require = createRequire(import.meta.url);
const { createPublishedPoints } = require('../src/points/published-points.js');
const { createPointIndex } = require('../src/points/current-index.js');
const { missionFingerprint } = require('../src/mission-session.js');

const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };
const RECORD = { lat: 37.5, lon: 35.25, boundary: true, entry: 'ODD', exit: null, source: 'AIP-TR', cycle: '2026-11-26' };
const answer = (records, extra = {}) => ({ state: 'OK', asOf: 'test', value: Object.entries(records).map(([key, record]) => ({ key, record })), ...extra });

/** A followed item whose answer the test changes: `say(next)` is a new answer and its event. */
function followed(first) {
  const sot = fakeSot('Syria', { answers: first ? { 'points.published': first } : {} });
  let current = first;
  let cue = () => {};
  const changes = [];
  const points = createPublishedPoints({ onChange: () => changes.push(points.version()) });
  points.start({ get: async (...a) => (current ? current : sot.get(...a)), subscribe: (topics, on) => { cue = on.onChange; return sot.subscribe(topics, on); } });
  return { points, changes, say: async (next) => { current = next; cue(); await settle(); } };
}

test('no SOT, or no answer: no points', async () => {
  const none = createPublishedPoints({ onChange: () => assert.fail('nothing changed') });
  none.start(null);
  assert.deepEqual(none.all(), []);
  const { points } = followed(null);
  await settle();
  assert.deepEqual(points.all(), []);
  assert.equal(points.version(), 0);
});

test('an answer gives name, place, whether it is on a boundary and its entry and exit; an old one still serves', async () => {
  const { points, say } = followed(answer({ QQAAA: RECORD }));
  await settle();
  const all = [{ name: 'QQAAA', lat: 37.5, lon: 35.25, boundary: true, navaid: null, entry: 'ODD', exit: null }];
  assert.deepEqual(points.all(), all);
  await say(answer({ QQAAA: RECORD }, { old: true }));
  assert.deepEqual(points.all(), all);
  points.stop();
  assert.deepEqual(points.all(), []);
});

test('the same answer again does not raise the version', async () => {
  const { points, changes, say } = followed(answer({ QQAAA: RECORD }));
  await settle();
  const first = points.version();
  await say(answer({ QQAAA: { ...RECORD, cycle: '2026-12-24' } }, { asOf: 'later' }));
  assert.equal(points.version(), first, 'a cycle is no difference to a route');
  assert.deepEqual(changes, [first]);
  await say(answer({ QQAAA: { ...RECORD, lat: 37.6 } }));
  assert.equal(points.version(), first + 1);
  assert.deepEqual(changes, [first, first + 1]);
});

const POINT = { name: 'QQAAA', lat: 37.5, lon: 35.25, boundary: true };
const missionOf = (lat = 36) => ({ theatre: 'Syria', waypoints: [{ name: 'WEST1', lat, lon: 34 }], airports: [], drawings: [] });

/** The index over a mission and points the test replaces. */
function indexed(t) {
  const cap = crcLog.capture();
  t.after(() => cap.stop());
  const now = { mission: missionOf(), points: [], version: 0 };
  const index = createPointIndex({ missionData: () => now.mission, airspaces: { version: () => 'v', routeFixes: () => [] },
    published: { all: () => now.points, version: () => now.version }, log: crcLog.logger('flight') });
  return { now, index, warned: () => cap.lines.filter((l) => l.includes('published point')) };
}

test('a new cycle is in the index at once, and leaves the mission fingerprint as it was', (t) => {
  const { now, index } = indexed(t);
  const [print, copy] = [missionFingerprint(now.mission), structuredClone(now.mission)];
  assert.equal(index().published.size, 0);
  Object.assign(now, { points: [POINT], version: 1 });
  assert.equal(index().published.has('QQAAA'), true);
  assert.equal(index(), index(), 'rebuilt only when something moved');
  assert.equal(missionFingerprint(now.mission), print);
  assert.deepEqual(now.mission, copy);
});

test('a new mission is a new index, and no mission is none', (t) => {
  const { now, index } = indexed(t);
  Object.assign(now, { points: [{ ...POINT, name: 'WEST1' }], version: 1 });
  assert.equal(index().published.has('WEST1'), false);
  now.mission = { ...missionOf(), waypoints: [] };
  assert.equal(index().published.has('WEST1'), true);
  now.mission = null;
  assert.equal(index(), null);
});

test('mission points away from their published place are logged once per mission load, in one line', (t) => {
  const { now, index, warned } = indexed(t);
  index();
  assert.equal(warned().length, 0);
  Object.assign(now, { points: [{ ...POINT, name: 'WEST1' }], version: 1 });
  index();
  now.mission = { ...now.mission, theatre: 'Syria' }; // the same load, its picture made again
  index();
  assert.equal(warned().length, 1);
  now.mission = missionOf(36.1);
  index();
  assert.equal(warned().length, 2);
});
