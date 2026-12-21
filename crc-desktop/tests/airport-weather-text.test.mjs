// The airport panel's weather words (V26-PLAN-4A step 9): crc-sync's per-field observation (sim/field-weather.js) as a
// METAR-like line, its detail, the wind on a runway end, and the reasons nothing is known.
import test from 'node:test';
import assert from 'node:assert/strict';
import { endWind, reasonText, weatherDetail, weatherLine } from '../app/public/js/panels/airport/weather-text.js';
import { setAirportState, observationOf, weatherReason, atisOffReason } from '../app/public/js/panels/airport/airport-state.js';

const OBS = {
  wind: { calm: false, fromTrue: 270, fromMagnetic: 265, speedKt: 10, gustKt: 21 },
  visibility: { sm: 10, less: false }, presentWeather: [],
  sky: { state: 'OK', clear: false, obscured: false, layers: [{ cover: 'FEW', heightFt: 3500 }, { cover: 'BKN', heightFt: 9000 }], ceilingFt: 9000 },
  temperatureC: 18, altimeterInHg: 29.92, qnhHpa: 1013, qfeHpa: 1004,
};

test('the line: wind, visibility, sky and weather; altimeter and temperature beside; grey in VFR', () => {
  assert.deepEqual(weatherLine(OBS), { value: '265/10G21 VIS 10 FEW035 BKN090', extra: 'A2992 · 18°C', tone: '' });
  assert.equal(weatherLine({ ...OBS, wind: { ...OBS.wind, calm: true } }).value.split(' ')[0], 'CALM');
  assert.equal(weatherLine({ ...OBS, wind: { ...OBS.wind, fromMagnetic: null, gustKt: null } }).value.split(' ')[0], '---/10');
});

test('IFR is amber, LIFR orange; an obscured field and a low visibility with weather', () => {
  const at = (sky, vis, wx = []) => weatherLine({ ...OBS, sky: { ...OBS.sky, ...sky }, visibility: vis, presentWeather: wx });
  assert.equal(at({ layers: [{ cover: 'OVC', heightFt: 800 }], ceilingFt: 800 }, { sm: 5, less: false }).tone, 'attn');
  assert.equal(at({}, { sm: 2.5, less: false }).tone, 'attn');
  assert.deepEqual(at({ obscured: true, layers: [], ceilingFt: 0 }, { sm: 0.25, less: true }, ['FOG']),
    { value: '265/10G21 VIS <1/4 OBSC FG', extra: 'A2992 · 18°C', tone: 'bad' });
  assert.equal(at({ clear: true, layers: [], ceilingFt: null }, { sm: 1.25, less: false }, ['RAIN', 'MIST']).value, '265/10G21 VIS 1 1/4 CLR RA BR');
  assert.equal(at({ state: 'UNKNOWN', reason: 'NO_PRESET_RECORD' }, { sm: 10, less: false }).tone, 'attn');
  assert.equal(at({ state: 'UNKNOWN', reason: 'NO_PRESET_RECORD' }, { sm: 10, less: false }).value, '265/10G21 VIS 10 SKY ?');
});

test('the detail says where each number is from', () => {
  assert.deepEqual(weatherDetail(OBS), [
    'wind 265°M (270°T) at 10 kt, gusts 21',
    'visibility 10 SM',
    'few 3,500 ft, broken 9,000 ft: ceiling 9,000 ft',
    'temperature 18°C at the field · no dew point in DCS',
    'altimeter 29.92 inHg · QNH 1013 hPa · QFE 1004 hPa',
  ]);
  assert.equal(weatherDetail({ ...OBS, sky: { state: 'UNKNOWN', reason: 'NO_PRESET_RECORD' } })[2], 'sky unknown: no preset record');
});

test('the wind on a runway end, from its number: head or tail, cross from the left or right', () => {
  assert.deepEqual(endWind({ ...OBS.wind, fromMagnetic: 270, speedKt: 20 }, 'LTAG/23'), { headKt: 15, crossKt: 13, side: 'R', text: '13 X R · 15 HEAD' });
  assert.equal(endWind({ ...OBS.wind, fromMagnetic: 270, speedKt: 20 }, 'LTAG/05').text, '13 X L · 15 TAIL');
  assert.equal(endWind({ ...OBS.wind, calm: true }, 'LTAG/05').text, 'CALM');
  assert.equal(endWind({ ...OBS.wind, fromMagnetic: null }, 'LTAG/05'), null);
});

test('reasons read as words; the airport-state message is kept whole', () => {
  assert.equal(reasonText('NO_PRESET_RECORD'), 'no preset record');
  assert.equal(reasonText(null), '');
  setAirportState({ observations: { LTAG: OBS }, weather: 'OK', atisOff: { LTAN: 'NO_FREQUENCY' } });
  assert.equal(observationOf('LTAG'), OBS);
  assert.equal(observationOf('LTAN'), null);
  assert.equal(weatherReason(), 'OK');
  assert.equal(atisOffReason('LTAN'), 'NO_FREQUENCY');
  assert.equal(atisOffReason('LTAG'), null);
  setAirportState(null);
  assert.equal(weatherReason(), null);
});
