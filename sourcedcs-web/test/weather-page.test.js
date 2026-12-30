'use strict';
/* The weather pages' own rules (public/js/weather/): the pilot's two hours, the drawings, the admin's form. */
const test = require('node:test');
const assert = require('node:assert/strict');
const Flight = require('../public/js/weather/flight.js');
const Draw = require('../public/js/weather/draw.js');
const View = require('../public/js/weather/view.js');
const Codes = require('../public/js/weather/codes.js');
const Form = require('../public/js/weather/form.js');

const FROM = Date.parse('2026-12-22T06:00:00Z');
const HOUR = 3600000;
const hour = (i, over = {}) => ({ atZuluMs: FROM + i * HOUR, category: 'VFR', wind: { calm: false, from: 50, kt: 8, gustKt: null }, runway: '05', headwindKt: 8, crosswindKt: -1,
  visibility: '10', visibilitySm: 10, weather: [], ceilingFt: null, sky: 'SCT045', altimeter: '30.02', temperatureC: 6, clouds: [{ cover: 'SCT', baseFt: 4500, topFt: 5800 }], fogTopFt: null,
  light: 'DAY', ft6500: { from: 60, kt: 12 }, fl260: { from: 300, kt: 35 }, chance: null, ...over });
const day = (over = {}) => Array.from({ length: 24 }, (_, i) => (over[i] === null ? null : hour(i, over[i])));
const ENDS = [{ id: '05', headingTrue: 52.7, approaches: ['ILS', 'TAC', 'PA'] }, { id: '23', headingTrue: 232.7, approaches: [] }];

test('the hours: the next and two later, the picked ones by time, the arrival after the departure, never an unknown one', () => {
  assert.deepEqual(Flight.choose(day(), {}), { dep: 1, arr: 3 });
  assert.deepEqual(Flight.choose(day(), { dep: FROM + 6 * HOUR, arr: FROM + 8 * HOUR }), { dep: 6, arr: 8 });
  assert.deepEqual(Flight.choose(day(), { dep: FROM + 9 * HOUR, arr: FROM + 8 * HOUR }), { dep: 9, arr: 11 });
  assert.deepEqual(Flight.choose(day(), { dep: FROM + 22 * HOUR }), { dep: 22, arr: 23 });
  assert.deepEqual(Flight.choose(day(), { dep: FROM - HOUR }), { dep: 1, arr: 3 });
  const short = day(Object.fromEntries(Array.from({ length: 20 }, (_, i) => [i + 4, null])));
  assert.deepEqual(Flight.choose(short, { dep: FROM + 3 * HOUR }), { dep: 1, arr: 3 });
  assert.equal(Flight.choose(day().map(() => null), {}), null);
});

test('the alternate: an hour before to an hour after, 2,000 ft and 3 SM, a chance counted in', () => {
  const of = (over) => Flight.alternate(day(over), 8);
  assert.equal(of({}), 'NOT REQUIRED');
  assert.equal(of({ 9: { ceilingFt: 1900 } }), 'REQUIRED');
  assert.equal(of({ 7: { visibilitySm: 2.5 } }), 'REQUIRED');
  assert.equal(of({ 6: { visibilitySm: 0.5 }, 10: { ceilingFt: 100 } }), 'NOT REQUIRED');
  assert.equal(of({ 8: { ceilingFt: 2000, visibilitySm: 3 } }), 'NOT REQUIRED');
  assert.equal(of({ 9: { chance: { kind: 'PROB30', visibilitySm: 1.5 } } }), 'REQUIRED');
  assert.equal(of({ 9: null }), 'NO FORECAST');
  assert.equal(Flight.alternate(day(), 23), 'NOT REQUIRED');
});

test('the approach and the chance at arrival', () => {
  const chance = { kind: 'TEMPO', visibility: '1 1/2', visibilitySm: 1.5, weather: ['RA', 'BR'] };
  assert.deepEqual(Flight.plan(day(), ENDS, { dep: 6, arr: 8 }), { ete: '2+00', alternate: 'NOT REQUIRED', approach: 'VISUAL RWY 05', chance: { kind: 'PROB30', text: 'NIL' } });
  const low = Flight.plan(day({ 8: { category: 'IFR', chance } }), ENDS, { dep: 6, arr: 8 });
  assert.deepEqual([low.approach, low.chance], ['ILS/TACAN/PAR RWY 05', { kind: 'TEMPO', text: '1 1/2SM RA BR' }]);
  assert.equal(Flight.approach(hour(0, { category: 'IFR', runway: '23' }), ENDS), 'NIL');
});

test('the drawings: heights, barbs, both ends of a runway once, night on either side of now', () => {
  assert.deepEqual([0, 1000, 5000, 30000, 45000].map(Draw.yOf), [220, 180, 130, 0, 0]);
  assert.equal(Draw.barb(65), 'M0 0V-26M0 -26L10 -23L0 -20M0 -18L10 -22M0 -13L5 -15');
  assert.equal(Draw.barb(5), 'M0 0V-26M0 -21L5 -23');
  assert.deepEqual(Draw.runways(ENDS), [{ id: '05', other: '23', heading: 52.7 }]);
  assert.equal(Draw.runways([{ id: '18L', headingTrue: 180 }])[0].other, '36R');
  assert.deepEqual(Draw.nights({ setZuluMs: FROM + 8 * HOUR, riseZuluMs: FROM + 23 * HOUR }, FROM), [[8, 23]]);
  assert.deepEqual(Draw.nights({ riseZuluMs: FROM + 2 * HOUR, setZuluMs: FROM + 12 * HOUR }, FROM), [[0, 2], [12, 24]]);
});

const field = (over = {}) => ({ name: 'Incirlik', ends: ENDS, observation: { ...hour(0), }, metar: 'METAR LTAG', nextChange: null, taf: 'TAF LTAG',
  atis: { letter: 'K', text: 'A.\nB.', uhf: 251, vhf: null, off: null }, sun: { setZuluMs: FROM + 8 * HOUR, riseZuluMs: FROM + 23 * HOUR }, hours: day(), ...over });

test('the page: colours only what limits, says what is missing, escapes what it was given', () => {
  const html = View.flight(field({ hours: day({ 3: { ceilingFt: 2500, category: 'MVFR' }, 4: { chance: { kind: 'PROB30', visibility: '1/2', visibilitySm: 0.5, weather: ['FG'] } }, 5: null }) }), { dep: 1, arr: 3 }, () => '12:00', 'CET');
  assert.match(html, /<td class="wx-mvfr">2,500<\/td>/);
  assert.match(html, /<td class="wx-lifr">\[0\.5\]<\/td>/);
  assert.equal((html.match(/data-hour=/g) || []).length, 23);
  assert.match(View.flight(field({ hours: day({ 3: { sky: 'BKN044 BKN180 FEW280' } }) }), { dep: 1, arr: 3 }, () => '12:00', 'CET'), /<td>BKN044<br>BKN180<br>FEW280<\/td>/);
  assert.match(View.flight(field(), null), /NO FORECAST/);
  assert.match(View.now(field({ observation: null, metar: null })), /NO OBSERVATION/);
  assert.match(View.now(field({ atis: { letter: null, text: null, uhf: null, vhf: null, off: 'NO_FREQUENCY' } })), /OFF AIR<\/strong><br>NO FREQUENCY/);
  assert.doesNotMatch(View.outlook([], '<img>'), /<img>/);
});

test('miles in quarters, never better than they are', () => {
  assert.deepEqual([0.2, 0.5, 1.62, 3, 6, 6.2].map(Codes.miles), ['0', '1/2', '1 1/2', '3', '6', '6+']);
});

// ── the admin's form ──
const RAIN = { key: 'RainyPreset1', covers: ['BKN', 'BKN'], precipitation: 'RAIN', baseMinM: 420, baseMaxM: 2940 };
const AUTOMATIC = { date: '2026-12-22', time: '23:25' };
const FORM = { dir: '220', kt: '14', gust: '24', preset: 'RainyPreset1', base: '2500', vis: '3', fogFrom: '', fogUntil: '', temp: '11', altimeter: '29.78', ...AUTOMATIC };
const near = (a, b, by) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);

test('the form as a request, in SI; an empty start is automatic, a written one is sent even when it equals it', () => {
  const { kind, weather, start } = Form.toRequest({ ...FORM, date: '', time: '' });
  assert.deepEqual([kind, start, weather.fog, weather.clouds.preset, weather.wind.fromDegTrue], ['SET', null, null, 'RainyPreset1', 220]);
  near(weather.wind.speedMps, 7.2, 0.01); near(weather.wind.turbulenceMps, 5.14, 0.01);
  near(weather.clouds.baseM, 762, 0.1); near(weather.visibilityM, 4828, 1); near(weather.qnhHpa, 1008.5, 0.1);
  const fog = Form.toRequest({ ...FORM, preset: '', gust: '0', vis: '0.5', fogFrom: '02:00', fogUntil: '07:30', time: '09:00' });
  assert.deepEqual([fog.weather.clouds, fog.weather.visibilityM, fog.weather.wind.turbulenceMps, fog.start], [null, 80000, 0, { date: '2026-12-22', localTime: '09:00' }]);
  assert.deepEqual([fog.weather.fog.fromZ, fog.weather.fog.untilZ], ['02:00', '07:30']); near(fog.weather.fog.visibilityM, 805, 1);
});

test('what is out of range is named before it is sent', () => {
  const of = (over) => Form.problem({ ...FORM, ...over }, RAIN);
  assert.equal(of({}), null);
  assert.equal(of({ base: '900' }), 'BASE OUT OF RANGE: 1,400-9,600 ft');
  assert.match(of({ base: '' }), /^BASE/);
  assert.match(of({ kt: '' }), /^WIND SPEED/);
  assert.match(of({ gust: '5' }), /^GUSTS BELOW/);
  assert.match(of({ fogFrom: '02:00' }), /BOTH OR NONE/);
  assert.match(of({ fogFrom: '02:00', fogUntil: '07:30', vis: '10' }), /^VIS IN FG/);
  assert.match(of({ date: '' }), /^START AND DATE/);
  assert.equal(Form.problem({ ...FORM, preset: '', base: '' }, null), null);
});

const planned = (over = {}) => ({ date: '2026-12-23', source: 'AUTO', requestId: null, by: null, at: FROM, anchor: null, weather: {
  wind: { fromDegTrue: 220, speedMps: 7.2, turbulenceMps: 5.14 }, clouds: { preset: 'RainyPreset1', baseM: 762 }, visibilityM: 4828, fog: null, temperatureSeaLevelC: 11, qnhHpa: 1008.5,
  sky: { state: 'OK', precipitation: 'RAIN', layers: [{ cover: 'BKN', baseM: 762, thicknessM: 500 }] } }, ...over });
const NEXT = { realMs: Date.parse('2026-12-23T06:00:00Z'), zuluMs: Date.parse('2026-12-22T20:25:30Z'), utcOffsetHours: 3 };

test('a planned day as the form and as the panel, there and back', () => {
  assert.deepEqual(Form.fromDay(planned(), NEXT), { dir: 220, kt: 14, gust: 24, preset: 'RainyPreset1', base: 2500, vis: 3, fogFrom: '', fogUntil: '', temp: 11, altimeter: 29.78, date: '', time: '' });
  assert.deepEqual(Form.toRequest({ ...FORM, ...AUTOMATIC }).start, { date: AUTOMATIC.date, localTime: AUTOMATIC.time });
  assert.deepEqual(Form.describe(planned()), { wind: '220/14G24', visibility: '3', sky: 'BKN025', weather: 'RA', fog: 'NIL', temperature: '11 °C', altimeter: '29.78' });
  const own = planned({ anchor: { realMs: 1, zuluMs: Date.parse('2026-12-24T06:00:00Z') } });
  assert.deepEqual(Form.startOf(own, NEXT), { date: '2026-12-24', time: '09:00' });
  const foggy = planned();
  foggy.weather.fog = { keys: [[2, 850, 200], [7, 850, 200], [8, 20000, 200], [9, 20000, 0]].map(([h, visibilityM, thicknessM]) => ({ atZuluMs: Date.parse('2026-12-23T00:00:00Z') + h * HOUR, visibilityM, thicknessM })) };
  foggy.weather.visibilityM = 80000;
  assert.deepEqual([Form.describe(foggy).fog, Form.describe(foggy).visibility], ['FG 0200Z-0700Z', '1/2']);
});

test('the start says what holds at any restart: game against real time when automatic, else the time entered', () => {
  const next = (zulu) => ({ realMs: Date.parse('2026-12-23T06:00:00Z'), zuluMs: Date.parse(zulu), utcOffsetHours: 3 });
  assert.equal(Form.startText('', next('2026-12-22T21:00:00Z')), 'AUTO: GAME L = REAL Z − 6 H');
  assert.equal(Form.startText('', next('2026-12-22T23:00:00Z')), 'AUTO: GAME L = REAL Z − 4 H');
  assert.equal(Form.startText('09:00', next('2026-12-22T21:00:00Z')), 'GAME 0900L AT START');
});

test('PENDING until the weather service has worked the request in', () => {
  const plan = { nextStart: NEXT, usedRequestId: 'old', next: null, days: [planned({ date: '2026-12-22' }), planned(), planned({ date: '2026-12-24' })] };
  const of = (request, next = null) => Form.nextOf({ request, plan: { ...plan, next } });
  const mine = planned({ source: 'ADMIN', requestId: 'r1' });
  assert.deepEqual([of(null).pending, of(null).day.date, of(null).after.map(d => d.date)], [false, '2026-12-23', ['2026-12-24']]);
  assert.equal(of({ id: 'old', kind: 'SET' }).pending, false);
  assert.equal(of({ id: 'r1', kind: 'SET' }).pending, true);
  assert.deepEqual([of({ id: 'r1', kind: 'SET' }, mine).pending, of({ id: 'r1', kind: 'SET' }, mine).day.source], [false, 'ADMIN']);
  assert.equal(of({ id: 'r2', kind: 'REROLL' }, mine).pending, true);
  assert.equal(of({ id: 'a', kind: 'AUTO' }, mine).pending, true);
  assert.equal(of({ id: 'a', kind: 'AUTO' }).pending, false);
});

test('a ready-made weather whose preset DCS no longer has is not offered', () => {
  assert.deepEqual(Form.ready([RAIN]).map(r => r.name), ['Clear', 'Rain', 'Morning fog']);
  assert.equal(Form.presetName(RAIN), 'BKN/BKN RA (RainyPreset1)');
});
