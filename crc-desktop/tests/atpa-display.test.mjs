import { test } from 'node:test';
import assert from 'node:assert/strict';
import { atpaBlockSeg, atpaFeatures } from '../app/public/js/atpa-display.js';
import { atcBlockLines } from '../app/public/js/track-label.js';

/* ATPA's display (STATE-MODEL-PLAN-S4-ALERTS Task 20). */

const P = { sa: '#FFFF00', alert: '#FF3C3C' };
const a = (level, over = {}) => ({ id: `ATPA:7:9:${level}`, kind: 'ATPA', leader: '7', follower: '9', distanceNm: 4, requiredNm: 3.5, level, ...over });

test('the follower\'s block gets the distance, yellow or red; the leader\'s nothing; a suppressed one nothing', () => {
  assert.deepEqual(atpaBlockSeg([a('CAUTION')], '9', P), { text: '4.0', color: P.sa });
  assert.deepEqual(atpaBlockSeg([a('WARNING')], '9', P), { text: '4.0', color: P.alert });
  assert.equal(atpaBlockSeg([a('WARNING')], '7', P), null);
  assert.equal(atpaBlockSeg([a('WARNING', { suppressed: true })], '9', P), null);
});

test('line 3 ends with the ATPA distance', () => {
  const t = { id: 9, label: { callsign: 'VIPER11' }, altitude: { source: 'MODE_C', ft: 3000 } };
  const lines = atcBlockLines(t, { kind: 'FDB', line0: [] }, { speedKt: 180, atpa: { text: '4.0', color: P.alert } });
  const last = lines[lines.length - 1];
  assert.deepEqual(last[last.length - 1], { text: '4.0', color: P.alert, blink: false });
});

test('a cone from the follower toward the leader, as long as the required minimum', () => {
  const pos = { 9: { lat: 37, lon: 35 }, 7: { lat: 37.1, lon: 35 } };
  const fc = atpaFeatures([a('WARNING')], (id) => pos[id], P);
  assert.equal(fc.features.length, 1);
  const ring = fc.features[0].geometry.coordinates[0];
  assert.deepEqual(ring[0], [35, 37]);
  assert.ok(Math.abs(ring[1][1] - 37 - (3.5 * 1852) / 111320) < 1e-3, 'reaches 3.5 NM north');
  assert.equal(fc.features[0].properties.color, P.alert);
  assert.equal(atpaFeatures([a('WARNING')], () => null, P).features.length, 0, 'not in the picture');
});
