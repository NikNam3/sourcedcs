// The ATIS text (V26-PLAN-4A step 5, ADR 0189; 7110.65 2-9-3, 2-4-16, 2-4-17): FAA order, words as spoken.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { atisText, spokenVisibility } = require('../src/atis/text.js');
const { spokenHeight } = require('../src/spoken.js');

const OBS = {
  wind: { calm: false, fromTrue: 270, fromMagnetic: 265, speedKt: 10, gustKt: null },
  visibility: { sm: 10, less: false },
  presentWeather: [],
  sky: { state: 'OK', clear: false, obscured: false, layers: [{ cover: 'SCT', heightFt: 2500 }, { cover: 'BKN', heightFt: 9000 }], ceilingFt: 9000 },
  temperatureC: 18,
  altimeterInHg: 29.92,
  qnhHpa: 1013,
  qfeHpa: 1004,
};
const AT = Date.UTC(2016, 5, 21, 10, 0);

test('the whole broadcast, in the order of 2-9-3', () => {
  const text = atisText({ name: 'Incirlik', letter: 'C', observedAt: AT, observation: OBS,
    ends: [{ end: 'LTAG/23', use: 'BOTH', approach: 'ILS' }] });
  assert.equal(text, [
    'INCIRLIK INFORMATION CHARLIE.',
    'ONE ZERO ZERO ZERO ZULU.',
    'WIND TWO SIX FIVE AT ONE ZERO.',
    'VISIBILITY ONE ZERO.',
    'TWO THOUSAND FIVE HUNDRED SCATTERED, CEILING NINER THOUSAND BROKEN.',
    'TEMPERATURE ONE EIGHT.',
    'ALTIMETER TWO NINER NINER TWO.',
    'I L S RUNWAY TWO THREE APPROACH IN USE.',
    'READ BACK ALL RUNWAY HOLD SHORT INSTRUCTIONS.',
    'ADVISE ON INITIAL CONTACT YOU HAVE INFORMATION CHARLIE.',
  ].join('\n'));
});

test('wind: calm, gusts, and a speed under ten said as one number', () => {
  const wind = (w) => atisText({ name: 'X', letter: 'A', observedAt: AT, observation: { ...OBS, wind: { ...OBS.wind, ...w } }, ends: [] }).split('\n')[2];
  assert.equal(wind({ calm: true, speedKt: 2 }), 'WIND CALM.');
  assert.equal(wind({ speedKt: 5 }), 'WIND TWO SIX FIVE AT FIVE.');
  assert.equal(wind({ fromMagnetic: 5, speedKt: 18, gustKt: 28 }), 'WIND ZERO ZERO FIVE AT ONE EIGHT GUSTS TWO EIGHT.');
});

test('visibility, present weather, a clear and an obscured sky, a negative temperature', () => {
  const lines = atisText({ name: 'X', letter: 'A', observedAt: AT, ends: [], observation: { ...OBS,
    visibility: { sm: 0.25, less: true }, presentWeather: ['SNOW', 'FOG'], temperatureC: -5,
    sky: { state: 'OK', clear: false, obscured: true, layers: [], ceilingFt: 0 } } }).split('\n');
  assert.equal(lines[3], 'VISIBILITY LESS THAN ONE QUARTER, SNOW, FOG.');
  assert.equal(lines[4], 'INDEFINITE CEILING ZERO.');
  assert.equal(lines[5], 'TEMPERATURE MINUS FIVE.');
  const clear = atisText({ name: 'X', letter: 'A', observedAt: AT, ends: [], observation: { ...OBS, sky: { state: 'OK', clear: true, obscured: false, layers: [], ceilingFt: null } } });
  assert.match(clear, /\nSKY CLEAR\.\n/);
});

test('runways: approaches in use, landing runways without one, departure runways only when they differ (2-9-3 e, f)', () => {
  const runways = (ends) => atisText({ name: 'X', letter: 'A', observedAt: AT, observation: OBS, ends }).split('\n').slice(7, -2);
  assert.deepEqual(runways([{ end: 'LTAG/05', use: 'BOTH', approach: null }]), ['LANDING AND DEPARTING RUNWAY ZERO FIVE.']);
  assert.deepEqual(runways([{ end: 'OXXX/28R', use: 'ARRIVALS', approach: 'TAC' }, { end: 'OXXX/28L', use: 'DEPARTURES', approach: null }]),
    ['TACAN RUNWAY TWO EIGHT RIGHT APPROACH IN USE.', 'DEPARTING RUNWAY TWO EIGHT LEFT.']);
  assert.deepEqual(runways([{ end: 'OXXX/28R', use: 'ARRIVALS', approach: null }]), ['LANDING RUNWAY TWO EIGHT RIGHT.']);
});

test('heights and visibilities as said', () => {
  assert.equal(spokenHeight(900), 'NINER HUNDRED');
  assert.equal(spokenHeight(12000), 'ONE TWO THOUSAND');
  assert.equal(spokenHeight(4500), 'FOUR THOUSAND FIVE HUNDRED');
  assert.equal(spokenVisibility({ sm: 1.25, less: false }), 'ONE AND ONE QUARTER');
  assert.equal(spokenVisibility({ sm: 2.75, less: false }), 'TWO AND THREE QUARTERS');
  assert.equal(spokenVisibility({ sm: 0.5, less: false }), 'ONE HALF');
});

test('a thunderstorm: the remarks of lightning and cumulonimbus, always, after the altimeter (2-9-3)', () => {
  const lines = atisText({ name: 'X', letter: 'A', observedAt: AT, ends: [], observation: { ...OBS, presentWeather: ['THUNDERSTORM'] } }).split('\n');
  assert.equal(lines[3], 'VISIBILITY ONE ZERO, THUNDERSTORM.');
  assert.deepEqual(lines.slice(6, 8), ['ALTIMETER TWO NINER NINER TWO.', 'LIGHTNING. CUMULONIMBUS.']);
  assert.doesNotMatch(atisText({ name: 'X', letter: 'A', observedAt: AT, ends: [], observation: { ...OBS, presentWeather: ['RAIN'] } }), /CUMULONIMBUS/);
});

test('closures that impact airport operations: each runway not open, after the runways in use (2-9-3)', () => {
  const lines = atisText({ name: 'X', letter: 'A', observedAt: AT, observation: OBS,
    ends: [{ end: 'OXXX/28R', use: 'BOTH', approach: null }],
    closed: [{ runway: 'OXXX/10L-28R', status: 'CLOSED' }, { runway: 'OXXX/05-23', status: 'SUSPENDED_WORKS' }, { runway: 'OXXX/01-19', status: 'SUSPENDED_INSPECTION' }] }).split('\n');
  assert.deepEqual(lines.slice(7, -2), [
    'LANDING AND DEPARTING RUNWAY TWO EIGHT RIGHT.',
    'RUNWAY ONE ZERO LEFT TWO EIGHT RIGHT CLOSED.',
    'RUNWAY ZERO FIVE TWO THREE CLOSED, WORK IN PROGRESS.',
    'RUNWAY ZERO ONE ONE NINER CLOSED FOR INSPECTION.',
  ]);
});
