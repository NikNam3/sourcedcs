/* What the map draws of the airspaces (airspace-layer.js): from the server's areas and rows alone, the layer menu deciding which. */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAirspaceFeatures, OUTLINE_COLOUR } from '../app/public/js/airspace-layer.js';
import * as m from '../app/public/js/airspace-layer-menu.js';
import { airspaceFrames, booked, LOW, HIGH } from './helpers/airspace-frames.mjs';
import { MOAE } from '../../crc-sync/tests/helpers/airspaces.mjs';

const T = 'Syria';
const ALL = m.setKind(m.defaultMenu(), 'JURISDICTION', true);
const BOOKINGS = [booked(1, LOW, '1800', '1930'), booked(2, HIGH, '1830', '1900'), booked(8, LOW, '1945', '2045', [], 0, 'MOAN')];
async function drawn({ menu = ALL, light = false, ...d } = {}) {
  const { areas, rows } = (await airspaceFrames({ bookings: BOOKINGS, ...d })).frame('CTR');
  return buildAirspaceFeatures(areas, rows, menu, T, { lightMode: light });
}
const of = (fc, id) => fc.features.filter(f => f.properties.id === id).map(f => f.properties);
const labels = (f, id) => of(f.labels, id).map(p => p.text);

test('hot is solid, with every hot block and its end', async () => {
  const f = await drawn();
  assert.deepEqual(of(f.outlines, 'MOAE').map(p => [p.dashed, p.thin, p.colour]), [[false, false, OUTLINE_COLOUR.dark.active]]);
  assert.deepEqual(labels(f, 'MOAE'), ['MOAE\n5000–15000 until 1930\n16000–25000 until 1900']);
});

test('cold is dashed, with its next booking, or only its limits', async () => {
  const f = await drawn();
  assert.deepEqual(of(f.outlines, 'MOAN').map(p => [p.dashed, p.colour]), [[true, OUTLINE_COLOUR.dark.other]]);
  assert.deepEqual([labels(f, 'MOAN'), labels(f, 'R-101')], [['MOAN\n5000–15000 from 1945'], ['R-101\nGND–12000']]);
});

test('a prohibited area is solid; alert areas, classes and routes are thin, with their limits', async () => {
  const f = await drawn();
  assert.deepEqual([of(f.outlines, 'P-7')[0].dashed, of(f.outlines, 'P-7')[0].thin, labels(f, 'P-7')], [false, false, ['P-7\nGND–UNL']]);
  for (const id of ['A-211', 'LTAG-CZ', 'IR-107']) assert.deepEqual([of(f.outlines, id)[0].dashed, of(f.outlines, id)[0].thin], [false, true], id);
  assert.deepEqual([labels(f, 'A-211'), labels(f, 'LTAG-CZ'), labels(f, 'LTAG-RAPCON')],
    [['A-211\nGND–6000'], ['LTAG-CZ\nClass D · GND–3000'], ['LTAG-RAPCON\nGND–FL280']]);
});

test('an area whose cut leaves nothing to draw takes no other one from the map', async () => {
  const { areas, rows } = (await airspaceFrames({ bookings: BOOKINGS })).frame('CTR');
  const gone = { ...areas.find(a => a.id === 'P-7'), id: 'P-8', geometry: { source: 'CIRCLE', centre: { lat: 37, lon: 35 }, radiusNm: 5, cut: { from: [36, 36], to: [38, 36] } } };
  const f = buildAirspaceFeatures([gone, ...areas], rows, ALL, T);
  assert.deepEqual([of(f.outlines, 'P-8'), labels(f, 'P-8'), of(f.outlines, 'MOAE').length], [[], [], 1]);
});

test('a route has its limits where they hold: one label for legs in a row with the same', async () => {
  const f = await drawn();
  assert.deepEqual(labels(f, 'IR-107'), ['IR-107\n500 AGL–5000', 'IR-107\n1000–5000']);
});

test('an area without an outline is not on the map', async () => {
  const f = await drawn({ areas: [{ ...MOAE, geometry: null }], bookings: [] });
  assert.equal(f.outlines.features.length + f.labels.features.length, 0);
});

test('the menu takes areas, labels and corridors off; grey only, also on the light map', async () => {
  const off = await drawn({ menu: m.setLayer(m.setOverride(ALL, T, 'MOAE', 'off'), 'labels', false) });
  assert.deepEqual([of(off.outlines, 'MOAE'), off.labels.features], [[], []]);
  const lines = await drawn({ menu: m.setLayer(m.setLayer(ALL, 'centrelines', true), 'corridors', false), light: true });
  assert.deepEqual([of(lines.outlines, 'IR-107').length, of(lines.centrelines, 'IR-107').length], [0, 1]);
  assert.equal(of(lines.outlines, 'MOAE')[0].colour, OUTLINE_COLOUR.light.active);
  for (const c of [...Object.values(OUTLINE_COLOUR.dark), ...Object.values(OUTLINE_COLOUR.light)]) {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
    assert.ok(Math.max(r, g, b) - Math.min(r, g, b) < 30, `${c} is a colour`);
  }
});
