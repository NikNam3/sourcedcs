// The PAR approaches in force (src/par/approach.js; docs/adr/0190, V26-PLAN-PAR §4.5): the controller's values over the
// file's, a null file TDZE from the DCS terrain, NO_TDZE when the terrain has none (5-12-10 b), the words of each value.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { DIRECTORY, THR05, parWorld } from './helpers/par-kit.mjs';

const require = createRequire(import.meta.url);
const { approachesOf } = require('../src/par/approach.js');

const deps = (world, { elevationFt = () => 238.4, variationAt = () => 5 } = {}) => ({ directory: DIRECTORY, world, elevationFt, variationAt });
const valueOf = (a, key) => a.values.find(v => v.key === key);

test('the PAR ends of the directory, in field and end order; a field without a par (Konya\'s LTAN) gives none', () => {
  const list = approachesOf(deps(parWorld()));
  assert.deepEqual(list.map(a => [a.id, a.field]), [['LTAG/05', 'LTAG'], ['LTAG/23', 'LTAG']]);
});

test('the file\'s values, a null TDZE from the terrain at the threshold to the foot; DA = TDZE + DH; course true and magnetic', () => {
  const seen = [];
  const [a] = approachesOf(deps(parWorld(), { elevationFt: (lat, lon) => { seen.push([lat, lon]); return 238.4; } }));
  assert.deepEqual(seen[0], [THR05.lat, THR05.lon]);
  assert.deepEqual(a.values.map(v => [v.key, v.value, v.default, v.set]),
    [['tdzeFt', 238, 238, false], ['tchFt', 50, 50, false], ['dhFt', 200, 200, false], ['gpaDeg', 3, 3, false]], 'LTAG: 3.00 (Q5)');
  assert.equal(a.daFt, 438);
  assert.equal(a.courseTrueDeg, 52.7);
  assert.equal(a.courseMagneticDeg, 48, '52.7 true less 5 E');
  assert.deepEqual(a.sensor, { elevation: 'OK', azimuth: 'OK', reason: null });
  assert.deepEqual(a.ref, { refLat: THR05.lat, refLon: THR05.lon, courseTrueDeg: 52.7, tdzeFt: 238, tchFt: 50, gpaDeg: 3, dhFt: 200 });
});

test('the PAR controller\'s values win on their end only; the others stay the file\'s', () => {
  const [a05, a23] = approachesOf(deps(parWorld({}, { 'LTAG/05': { gpaDeg: 3.06, dhFt: 250 } })));
  assert.deepEqual(valueOf(a05, 'gpaDeg'), { key: 'gpaDeg', word: 'GPA', clearWord: 'X GPA', value: 3.06, default: 3, set: true });
  assert.equal(valueOf(a05, 'dhFt').value, 250);
  assert.equal(valueOf(a05, 'tchFt').set, false);
  assert.equal(a05.daFt, 238 + 250);
  assert.equal(a05.ref.gpaDeg, 3.06, 'the plot is measured against the values in force');
  assert.equal(valueOf(a23, 'gpaDeg').value, 3);
});

test('no terrain at the threshold: no TDZE, the elevation INOP (5-12-10 b: the azimuth still works); a set TDZE clears it', () => {
  const [a] = approachesOf(deps(parWorld(), { elevationFt: () => null }));
  assert.equal(valueOf(a, 'tdzeFt').value, null);
  assert.equal(a.daFt, null);
  assert.deepEqual(a.sensor, { elevation: 'INOP', azimuth: 'OK', reason: 'NO_TDZE' });
  const [b] = approachesOf(deps(parWorld({}, { 'LTAG/05': { tdzeFt: 240 } }), { elevationFt: () => null }));
  assert.equal(b.sensor.elevation, 'OK');
  assert.equal(b.daFt, 440);
});

test('every value carries its words from the grammar; no variation: no magnetic course', () => {
  const [a] = approachesOf(deps(parWorld(), { variationAt: () => null }));
  assert.deepEqual(a.values.map(v => [v.word, v.clearWord]), [['TDZE', 'X TDZE'], ['TCH', 'X TCH'], ['DH', 'X DH'], ['GPA', 'X GPA']]);
  assert.equal(a.courseMagneticDeg, null);
});
