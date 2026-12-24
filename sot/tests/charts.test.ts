// The charts domain (docs/adr/0202): what a chart may hold, that a large one is taken, and tools/import-charts.ts. The
// names and places are invented.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { validateChart } from '../src/domains/charts/validate.ts';
import { withToolSot, type Obj } from './helpers/tool-sot.ts';
import { MOAE } from './helpers/airspace-records.ts';

const TOOL = fileURLToPath(new URL('../tools/import-charts.ts', import.meta.url));
const LIMIT = { timeout: 120_000 };

const RING = [
  [35, 37],
  [36, 37],
  [36, 38],
  [35, 37],
];
const feature = (type: string, form: string, coordinates: unknown, more: Obj = {}): Obj => ({
  type: 'Feature',
  properties: { type, name: 'QQ', ...more },
  geometry: { type: form, coordinates },
});
const chart = (kind: string, ...features: Obj[]): Obj => ({
  kind,
  source: 'AIP-TR',
  cycle: '2026-11-26',
  geojson: { type: 'FeatureCollection', features },
});
const TMA = feature('TMA', 'Polygon', [RING], { name: 'QQ TMA', limits: 'FL240/6500' });
const WAY = feature('LOW', 'LineString', [
  [35, 37],
  [36, 38],
]);

function refuses(record: Obj, expected: RegExp, key = 'Syria/QQ-TMA'): void {
  const checked = validateChart(key, record);
  assert.ok(!checked.ok, 'expected a refusal');
  assert.match(checked.detail, expected);
}

test('each kind takes its own types, on the geometry they have', () => {
  for (const [kind, ...features] of [
    ['AIRSPACE', TMA, feature('CTR', 'Polygon', [RING])],
    ['AIRWAYS', WAY, feature('HIGH', 'LineString', RING)],
    [
      'AIRFIELD',
      feature('RunwayElement', 'Polygon', [RING], { source: 'DCS' }),
      feature('ParkingStandLocation', 'Point', [35, 37], { name: null }),
    ],
  ] as [string, ...Obj[]][]) {
    const checked = validateChart('Syria/QQ-1', chart(kind, ...features));
    assert.ok(checked.ok, checked.ok ? '' : checked.detail);
  }
  refuses(chart('AIRSPACE', WAY), /^feature 0: type must be one of TMA, CTR/);
  refuses(chart('AIRSPACE', feature('TMA', 'LineString', RING)), /must be a Polygon/);
  refuses(chart('AIRSPACE', TMA, feature('TMA', 'Polygon', [RING.slice(0, 3)])), /^feature 1: .*each ring closed/);
  refuses(chart('AIRWAYS', feature('LOW', 'LineString', [[37, 95]])), /must be a LineString/);
});

test('a minimum altitude has its number, and a place for it inside its one ring; no other chart has them', () => {
  const sector = (more: Obj, rings: unknown = [RING], type = 'MVA'): Obj =>
    chart(
      'MINIMUM_ALTITUDES',
      feature(type, 'Polygon', rings, { name: null, altitudeFt: 2200, labelAt: [35.8, 37.3], ...more }),
    );
  for (const type of ['MVA', 'MIA']) {
    const checked = validateChart('Syria/QQ-MVA', sector({}, [RING], type));
    assert.ok(checked.ok, checked.ok ? '' : checked.detail);
  }
  for (const altitudeFt of [undefined, 0, -100, 2250, 22.5, '2200']) refuses(sector({ altitudeFt }), /altitudeFt/);
  for (const labelAt of [undefined, [35.1, 37.9], [37, 37.3], 'x']) refuses(sector({ labelAt }), /labelAt/);
  refuses(sector({}, [RING, RING]), /one ring/);
  refuses(chart('AIRSPACE', feature('TMA', 'Polygon', [RING], { altitudeFt: 2200 })), /unknown property altitudeFt/);
});

test('the record, its key and its properties', () => {
  refuses(chart('AIRSPACE', TMA), /^key/, 'Syria/qq');
  refuses(chart('NOTAM', TMA), /^kind must be one of AIRSPACE, AIRWAYS, AIRFIELD/);
  refuses({ ...chart('AIRSPACE', TMA), cycle: '26-11' }, /^cycle/);
  refuses(chart('AIRSPACE'), /no feature/);
  refuses(chart('AIRSPACE', feature('TMA', 'Polygon', [RING], { colour: 'red' })), /unknown property colour/);
  refuses(chart('AIRSPACE', feature('TMA', 'Polygon', [RING], { limits: '' })), /limits/);
});

test('a chart of a megabyte is taken, a change of that size to another item is not', LIMIT, () =>
  withToolSot(async (sot) => {
    const many = Array.from({ length: 9000 }, () => TMA);
    assert.ok(JSON.stringify(many).length > 1_000_000);
    const record = chart('AIRSPACE', ...many);
    assert.equal(await sot.send('charts', { op: 'put', key: 'Syria/BIG', record }), 200);
    assert.equal(await sot.send('airspaces', { op: 'put', key: 'Syria/BIG', record }), 413);
  }),
);

test('the import says what is new, sends it with --go, and then has nothing to send', LIMIT, () =>
  withToolSot(async (sot) => {
    const file = sot.write({
      theater: 'Syria',
      charts: { 'TR-TMA': chart('AIRSPACE', TMA), 'TR-LOW': chart('AIRWAYS', WAY) },
    });
    const dry = await sot.tool(TOOL, [file]);
    assert.match(dry.stdout, /new {2}Syria\/TR-TMA {2}AIRSPACE {2}1 shapes\n.*\nnothing sent/);
    assert.deepEqual(await sot.stored('charts'), []);
    assert.match((await sot.tool(TOOL, [file, '--go'])).stdout, /sent 2 charts/);
    assert.equal((await sot.stored('charts')).length, 2);
    assert.match((await sot.tool(TOOL, [file, '--go'])).stdout, /same {2}Syria\/TR-TMA[^]*sent 0 charts/);
  }),
);

test('the import refuses a broken chart, and an airspace the SOT has already', LIMIT, () =>
  withToolSot(async (sot) => {
    assert.equal(await sot.send('airspaces', { op: 'put', key: 'Syria/MOAE', record: MOAE }), 200);
    const moae = feature('TMA', 'Polygon', [RING], { name: 'moa e' });
    const twice = await sot.tool(TOOL, [
      sot.write({ theater: 'Syria', charts: { A1: chart('AIRSPACE', moae) } }),
      '--go',
    ]);
    assert.equal(twice.code, 2);
    assert.match(twice.stderr, /Syria\/A1: moa e is the airspace MOAE/);
    const broken = await sot.tool(TOOL, [sot.write({ theater: 'Syria', charts: { A1: chart('AIRSPACE') } }), '--go']);
    assert.equal(broken.code, 2);
    assert.deepEqual(await sot.stored('charts'), []);
  }),
);
