// The weather page's numbers and codes (src/reports/): categories, wind components, METAR.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { FIELD, NIGHT } from './helpers/forecast.mjs';

const require = createRequire(import.meta.url);
const { categoryOf } = require('../src/reports/category.js');
const { windComponents } = require('../src/reports/wind-components.js');
const { metarText } = require('../src/reports/metar.js');
const { observeField } = require('../src/sim/field-weather.js');

const sm = (n, less = false) => ({ sm: n, less });

test('the category at its limits', () => {
  const cases = [
    [sm(10), null, 'VFR'], [sm(6), 3001, 'VFR'], [sm(5), null, 'MVFR'], [sm(10), 3000, 'MVFR'], [sm(3), 1000, 'MVFR'],
    [sm(2.75), null, 'IFR'], [sm(10), 900, 'IFR'], [sm(1), 500, 'IFR'], [sm(0.75), null, 'LIFR'], [sm(10), 400, 'LIFR'],
    [sm(0.25, true), null, 'LIFR'], [sm(10), 0, 'LIFR'],
  ];
  for (const [visibility, ceilingFt, expected] of cases) assert.equal(categoryOf(visibility, ceilingFt), expected, `${visibility.sm} SM, ${ceilingFt} ft`);
});

test("head and crosswind as perf works them out (perf/tests/inputs.test.ts's values, in whole knots)", () => {
  const at = (fromDeg, speedKt, gustKt, heading) => windComponents({ fromDeg, speedKt, gustKt }, heading);
  assert.equal(at(360, 10, null, 1).headwindKt, 10);
  assert.equal(at(180, 10, null, 360).headwindKt, -10);
  assert.deepEqual(at(90, 10, null, 360), { headwindKt: 0, crosswindKt: 10 });
  assert.equal(at(270, 10, null, 360).crosswindKt, -10);
  assert.deepEqual(at(230, 8, 15, 220), { headwindKt: 8, crosswindKt: 3 });
});

test('a METAR in its order, with every kind of value', () => {
  const metar = (weather) => metarText('LTAG', { observedAt: Date.parse('2026-12-22T06:00:00Z'),
    observation: observeField({ dust: null, fog: null, ...weather }, FIELD, () => null) });
  const fog = { visibilityM: 850, thicknessM: 200 };
  assert.equal(metar({ ...NIGHT, fog }), 'METAR LTAG 220600Z 04004KT 1/2SM FG SCT045 06/ A3002');
  const clear = { state: 'OK', precipitation: 'NONE', layers: [] };
  assert.equal(metar({ ...NIGHT, fog: null, sky: clear, temperatureSeaLevelC: -2, wind: { fromDegTrue: 358, speedMps: 1, turbulenceMps: 0 } }),
    'METAR LTAG 220600Z 00000KT 10SM SKC M02/ A3002');
  assert.equal(metar({ ...NIGHT, fog: { visibilityM: 100, thicknessM: 200 }, wind: { fromDegTrue: 358, speedMps: 8, turbulenceMps: 6 } }),
    'METAR LTAG 220600Z 36016G27KT M1/4SM FG SCT045 06/ A3002');
  const inside = { state: 'OK', precipitation: 'RAIN', layers: [{ cover: 'OVC', baseM: 50, thicknessM: 500 }] };
  assert.match(metar({ ...NIGHT, fog: null, sky: inside }), / M1\/4SM RA VV000 /);
});
