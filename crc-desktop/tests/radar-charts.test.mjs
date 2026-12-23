// What a radar map draws of the charts, and how they are fetched (crc-sync docs/adr/0202). Names and places are invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { airwayLines, chartOutlines, legInside } from '../app/public/js/maps/radar-charts.js';
import { chartFeatures, loadCharts, onCharts } from '../app/public/js/maps/charts.js';

const way = (type, name, coordinates) => ({ type: 'Feature', properties: { type, name }, geometry: { type: 'LineString', coordinates } });
const zone = (type, name, limits) => ({ type: 'Feature', properties: { type, name, ...(limits && { limits }) }, geometry: { type: 'Polygon', coordinates: [[[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]]] } });
const SQUARE = [[0, 0], [10, 0], [10, 10], [0, 10]];

test('a TMA is an outline and a control zone a dashed one, each by its own switch, named by the Names switch', () => {
  const all = [zone('TMA', 'QQ TMA', '3500FT–FL240'), zone('CTR', null)];
  const { lines, names } = chartOutlines(all, { tma: true, ctr: true, names: true });
  assert.deepEqual(lines.map(f => [f.properties.dashed, f.properties.tip]), [[false, 'QQ TMA\n3500FT–FL240'], [true, '']]);
  assert.deepEqual(names.map(f => [f.properties.text, f.geometry.coordinates]), [['QQ TMA', [1, 1]]]);
  const zones = chartOutlines(all, { tma: false, ctr: true, names: false });
  assert.deepEqual([zones.lines.length, zones.lines[0].properties.dashed, zones.names.length], [1, true, 0]);
});

test('a leg is cut to the parts inside, whichever way it runs', () => {
  assert.deepEqual(legInside([-5, 5], [15, 5], [SQUARE]), [[[0, 5], [10, 5]]]);
  assert.deepEqual(legInside([15, 5], [5, 5], [SQUARE]), [[[10, 5], [5, 5]]]);
  assert.deepEqual(legInside([2, 2], [8, 8], [SQUARE]), [[[2, 2], [8, 8]]]);
  assert.deepEqual(legInside([-5, 12], [15, 12], [SQUARE]), []);
  const notched = [[0, 0], [10, 0], [10, 10], [6, 10], [6, 4], [4, 4], [4, 10], [0, 10]];
  assert.deepEqual(legInside([-2, 5], [12, 5], [notched]).map(p => p.map(([x]) => Math.round(x * 100) / 100)), [[0, 4], [6, 10]]);
  assert.equal(legInside([1, 5], [19, 5], [SQUARE, SQUARE.map(([x, y]) => [x + 10, y])]).length, 1, 'over the line between two of mine it is one');
});

test('airways are of one half of the sky, and a leg two of them share is drawn once with both names', () => {
  const ways = [way('LOW', 'QA2', [[1, 1], [2, 2], [3, 1]]), way('LOW', 'QA1', [[2, 2], [1, 1]]), way('HIGH', 'QM1', [[1, 1], [2, 2]])];
  assert.deepEqual(airwayLines(ways, 'Low', null).features.map(f => f.properties.tip), ['QA1 QA2', 'QA2']);
  assert.deepEqual(airwayLines(ways, 'High', null).features.map(f => f.properties.tip), ['QM1']);
  assert.deepEqual(airwayLines(ways, 'Off', null).features, []);
  assert.deepEqual(airwayLines(ways, 'Low', [[[50, 50], [51, 50], [51, 51]]]).features, []);
});

test('the charts are fetched for the theater, a failure is tried again, and another theater forgets them', async () => {
  const quiet = console.warn; console.warn = () => {};
  const asked = [], waits = []; let told = 0;
  onCharts(() => { told++; });
  const answers = [
    { ok: false, status: 503 },
    { ok: true, status: 200, headers: new Map([['etag', '"1"']]), json: async () => ({ theater: 'Syria', charts: [{ name: 'A', kind: 'AIRWAYS', geojson: { features: [1, 2] } }] }) },
    { ok: false, status: 304 },
    { ok: false, status: 503 },
  ];
  const o = { fetchFn: async (_, { headers }) => { asked.push(headers); return answers.shift(); }, wait: (fn) => waits.push(fn), stopWait: () => {} };
  await loadCharts('Syria', () => ({ a: 1 }), o);
  assert.deepEqual([waits.length, chartFeatures('AIRWAYS')], [1, []]);
  await waits[0]();
  assert.deepEqual([chartFeatures('AIRWAYS'), chartFeatures('AIRSPACE'), told], [[1, 2], [], 1]);
  await loadCharts('Syria', () => ({ a: 1 }), o);
  assert.deepEqual([asked[2], chartFeatures('AIRWAYS').length, waits.length], [{ a: 1, 'If-None-Match': '"1"' }, 2, 1]);
  await loadCharts('Caucasus', () => ({ a: 1 }), o);
  assert.deepEqual([asked[3], chartFeatures('AIRWAYS'), waits.length], [{ a: 1 }, [], 2]);
  console.warn = quiet;
});
