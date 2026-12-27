// Which static aircraft go when nothing else is left (docs/adr/0221): as few as can be, none a player sees, not over and over.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createRoomMaker } = require('../src/traffic/make-room.js');

const SIZE = { lengthM: 40, spanM: 40 };
const net = { spots: [0, 200, 400].map((x, i) => ({ id: i + 1, x, y: 0, widthM: 60, lengthM: 60, isShelter: false })) };
const at = (name, x, y = 0) => ({ name, x, y, lat: x, lon: y, spanM: 40 });
const [ONE, TWO, THREE, BESIDE] = [at('one', 0), at('two', 200), at('three', 400), at('beside', 300, 100)];

function kit({ seen = [], meters = { 1: 900, 2: 500, 3: 100 }, touched = { 3: [BESIDE] } } = {}) {
  const k = { ms: 0, away: [] };
  const maker = createRoomMaker({ parking: { takeAway: (field, names) => { k.away.push(names); return true; } }, isSeen: (p) => seen.includes(p.lat), wallClock: { now: () => k.ms } });
  k.make = (more = {}) => maker.makeRoom('QQQQ', net, SIZE, { places: [], things: [], parked: [ONE, TWO, THREE, BESIDE], kept: [], metersTo: (s) => meters[s.id] ?? null, touchedTo: (s) => touched[s.id] ?? [], ...more });
  return k;
}
const goes = (options, more) => { const k = kit(options); k.make(more); return k.away; };

test('the place with the fewest in the way, then the nearer', () => {
  assert.deepEqual(goes(), [['two']]);
  assert.deepEqual(goes({ meters: { 1: 900, 3: 100 } }), [['one']], 'the nearest costs two');
  assert.deepEqual(goes({ meters: { 3: 100 } }), [['three', 'beside']]);
});

test('none a player sees, none without a name, no place somebody has or no way leads to', () => {
  assert.deepEqual(goes({ seen: [200] }), [['one']]);
  assert.deepEqual(goes({}, { parked: [ONE, { ...TWO, name: null }, THREE, BESIDE] }), [['one']]);
  assert.deepEqual(goes({}, { kept: [2] }), [['one']]);
  assert.deepEqual(goes({}, { places: [{ x: 210, y: 0 }] }), [['one']]);
  assert.deepEqual(goes({ meters: {} }), []);
});

test('looked for once in a while only', () => {
  const k = kit();
  for (k.ms = 0; k.ms < 31_000; k.ms += 1000) k.make();
  assert.equal(k.away.length, 3);
});
