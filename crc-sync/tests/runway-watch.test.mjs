import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createRunwayWatch } = require('../src/traffic/runway-watch.js');
const { createDirectory } = require('../src/facility/directory.js');
const config = require('../config/efsp-facility-incirlik.json');
const { runwaySafety } = require('../config/alerting.json');

const directory = createDirectory([{ config }]);
const END = 'LTAG/05';
const { threshold, headingTrue } = directory.endGeometry(END);
const FT = 0.3048;
const FIELD_M = 72;
const missionData = () => ({ airports: [{ lat: threshold.lat, lon: threshold.lon, elev: FIELD_M }] });

/** An aircraft on the runway's line, `nm` before the threshold (after it where negative). */
function at(nm, aglFt, kt, id = 'sim:f1') {
  const r = headingTrue * Math.PI / 180;
  return { id, category: 1, lat: threshold.lat - nm / 60 * Math.cos(r), lon: threshold.lon - nm / 60 * Math.sin(r) / Math.cos(threshold.lat * Math.PI / 180),
    alt: FIELD_M + aglFt * FT, course: headingTrue, groundSpeed: kt / (3600 / 1852) };
}
const isFree = (...tracks) => createRunwayWatch({ directory, missionData, convergenceAt: () => 0, config: runwaySafety,
  trackStore: { getAll: () => tracks, get: (id) => tracks.find(t => t.id === id) } }).isFree(END, 'sim:me', 8);

test('the runway is not free for a departure from 8 NM out until the landing aircraft is off it, the last 100 ft and the threshold too', () => {
  for (const [nm, aglFt] of [[7, 2200], [1, 320], [0.2, 95], [0.05, 60], [-0.05, 120], [-0.3, 30], [-0.8, 0]]) assert.equal(isFree(at(nm, aglFt, 135)), false, `${nm} NM, ${aglFt} ft`);
});

test('it is free with an aircraft farther out, high over it, or taxiing before the threshold, and for the one that asks', () => {
  for (const [nm, aglFt, kt] of [[9, 2900, 150], [-0.5, 3000, 250], [0.2, 0, 15]]) assert.equal(isFree(at(nm, aglFt, kt)), true, `${nm} NM, ${aglFt} ft`);
  assert.equal(isFree(at(0.2, 95, 135, 'sim:me')), true);
});
