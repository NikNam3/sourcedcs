import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

// The mission picture (src/sim/mission-picture.js): crc-sync's own mission load joined with the SOT's theater.
const { createMissionPicture } = createRequire(import.meta.url)('../src/sim/mission-picture.js');

const ICAO = { Syria: { 'Incirlik AB': 'LTAG', Hatay: 'LTDA' }, Caucasus: { Batumi: 'UGSB' } };
const airfields = {
  icaoFor: (theater, ...names) => {
    const map = ICAO[theater] || {};
    for (const n of names) if (typeof n === 'string' && n in map) return map[n];
    return null;
  },
};
const airport = (name, dcsNames) => ({ name, icao: null, coalition: 2, lat: 37, lon: 35.4, elev: 70, dcsNames });
const LOAD = {
  bullseye: { blue: null, red: null }, waypoints: [], drawings: [],
  airports: [airport('Incirlik AB', ['', 'Incirlik AB']), airport('Hatay', ['Hatay', 'Hatay']), airport('Nowhere', ['', 'Nowhere'])],
};

function picture() {
  const ready = [];
  const p = createMissionPicture({ airfields, onReady: (pic) => ready.push(pic) });
  return { p, ready };
}

function assertSyria(pic) {
  assert.equal(pic.theatre, 'Syria');
  assert.deepEqual(pic.airports.map((a) => [a.name, a.icao]), [['Incirlik AB', 'LTAG'], ['Hatay', 'LTDA'], ['Nowhere', null]]);
  assert.deepEqual(Object.keys(pic.airports[0]), ['name', 'icao', 'coalition', 'lat', 'lon', 'elev'], 'the wire shape: no dcsNames');
  assert.equal(pic.waypoints, LOAD.waypoints);
}

test('load then theater: one onReady with ICAO filled', () => {
  const { p, ready } = picture();
  p.noteLoad(LOAD);
  assert.equal(ready.length, 0);
  assert.equal(p.last(), null);
  p.noteTheater('Syria');
  assert.equal(ready.length, 1);
  assertSyria(ready[0]);
  assert.equal(p.last(), ready[0]);
});

test('theater then load: the same', () => {
  const { p, ready } = picture();
  p.noteTheater('Syria');
  assert.equal(ready.length, 0);
  p.noteLoad(LOAD);
  assert.equal(ready.length, 1);
  assertSyria(ready[0]);
});

test('a theater change re-runs, the same theater does not', () => {
  const { p, ready } = picture();
  p.noteLoad(LOAD);
  p.noteTheater('Syria');
  p.noteTheater('Syria');
  assert.equal(ready.length, 1);
  p.noteTheater('Caucasus');
  assert.equal(ready.length, 2);
  assert.equal(ready[1].theatre, 'Caucasus');
  assert.deepEqual(ready[1].airports.map((a) => a.icao), [null, null, null]);
  p.noteLoad({ ...LOAD, airports: [airport('Batumi', ['Batumi', 'Batumi'])] });
  assert.equal(ready.length, 3, 'a new load re-runs');
  assert.deepEqual(ready[2].airports.map((a) => [a.name, a.icao]), [['Batumi', 'UGSB']]);
  assert.deepEqual(LOAD.airports.map((a) => a.icao), [null, null, null], 'the load itself is not changed');
});

test('no theater: no onReady', () => {
  const { p, ready } = picture();
  p.noteLoad(LOAD);
  p.noteTheater(null);
  p.noteTheater('');
  assert.equal(ready.length, 0);
  assert.equal(p.last(), null);
});
