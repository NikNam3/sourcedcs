// A field's TAF from the forecast (src/reports/taf.js): fog that lifts, a front, a chance, an amendment, a clock that ends.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { FIELD, forecast, FRONT, NIGHT, source, z } from './helpers/forecast.mjs';

const require = createRequire(import.meta.url);
const { tafOf } = require('../src/reports/taf.js');
const NOW = z('22T06:20');
const taf = (over, now = NOW) => tafOf('LTAG', source(over), FIELD, now);

test('fog that lifts is a BECMG, the front an FM, the chance a PROB30, in time order', () => {
  assert.equal(taf().text, [
    'TAF LTAG 220600Z 2206/2306 04004KT 1/2SM FG SCT045',
    '  BECMG 2207/2208 P6SM NSW',
    '  FM222025 27014G24KT 3SM RA BKN025 OVC060',
    '  PROB30 2303/2306 1 1/2SM RA BR',
  ].join('\n'));
  assert.deepEqual(taf().nextChange, { atZuluMs: z('22T07:10'), text: 'P6SM' });
  assert.deepEqual(taf({}, z('22T09:00')).nextChange, { atZuluMs: z('22T20:25'), text: '3SM RA BKN025 OVC060' });
  assert.equal(taf({}, z('22T21:00')).nextChange, null);
});

test('an amended one says so and begins with the hour it was amended in', () => {
  assert.match(taf({ amendedAtZuluMs: z('22T09:12') }, z('22T09:13')).text, /^TAF AMD LTAG 220912Z 2209\/2306 04004KT P6SM SCT045\n/);
});

test('it ends where the forecast does, and at midnight says 24', () => {
  const [first] = forecast().segments;
  assert.match(taf({ untilZuluMs: z('22T20:25'), segments: [first], chances: [] }).text, / 2206\/2220 /);
  assert.match(taf({ issuedAtZuluMs: z('22T00:00'), segments: [{ ...first, fromZuluMs: z('22T00:00') }], chances: [] }, z('22T01:00')).text, / 2200\/2224 /);
});

test('without a forecast for now there is none; a mission that was not planned is its own forecast', () => {
  assert.equal(tafOf('LTAG', { forecast: null, simWeather: null }, FIELD, NOW), null);
  assert.equal(taf({}, z('25T06:00')), null);
  const unplanned = { segments: [{ fromZuluMs: z('22T06:00'), weather: null }], chances: [] };
  assert.equal(taf(unplanned), null);
  const flown = tafOf('LTAG', { forecast: forecast(unplanned), simWeather: { ...FRONT, fog: null, dust: null } }, FIELD, NOW);
  assert.equal(flown.text, 'TAF LTAG 220600Z 2206/2306 27014G24KT 3SM RA BKN025 OVC060');
});

test('fog that closes in and lifts again makes two groups; a flicker makes none', () => {
  const key = (at, visibilityM, thicknessM = 200) => ({ atZuluMs: z(at), visibilityM, thicknessM });
  const only = (keys) => taf({ segments: [{ fromZuluMs: z('22T06:00'), weather: { ...NIGHT, fog: { keys } } }], chances: [] }).text.split('\n').slice(1);
  assert.deepEqual(only([key('23T01:00', 20_000), key('23T02:00', 5500), key('23T04:00', 5500), key('23T05:00', 20_000)]),
    ['  BECMG 2301/2302 3SM BR', '  BECMG 2304/2305 P6SM NSW']);
  assert.deepEqual(only([key('23T01:00', 20_000), key('23T01:20', 900), key('23T01:40', 20_000)]), []);
});
