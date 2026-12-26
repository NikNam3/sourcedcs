// What the website gets of an airport (src/reports/field-report.js, area.js) and when it is sent (src/app/reports-wiring.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { FIELD, forecast, NIGHT, source, z } from './helpers/forecast.mjs';

const require = createRequire(import.meta.url);
const { fieldReport } = require('../src/reports/field-report.js');
const { areaForecast } = require('../src/reports/area.js');
const { buildReports } = require('../src/app/reports-wiring.js');
const { observeField } = require('../src/sim/field-weather.js');

const NOW = z('22T06:20');
const AIRPORT = { name: 'Incirlik', icao: 'LTAG', elev: FIELD.elevM, lat: FIELD.lat, lon: FIELD.lon };
const ENDS = [{ id: '05', headingTrue: 52.7, approaches: ['ILS'] }, { id: '23', headingTrue: 232.7, approaches: ['ILS', 'PA'] }];
const observation = observeField({ ...NIGHT, dust: null, fog: { visibilityM: 850, thicknessM: 200 } }, FIELD, () => 35);
const ATIS = { letter: 'K', text: 'INCIRLIK INFORMATION KILO.', uhf: 251, vhf: 128.05, off: null };
const report = (over = {}) => fieldReport({ icao: 'LTAG', airport: AIRPORT, ends: ENDS, calmWindEnd: '05', inUse: ['05'],
  official: { observedAt: z('22T06:00'), observation }, atis: ATIS, source: source(), now: NOW, ...over });

test('the observation, with the runway in use and its wind', () => {
  const { observation: o, metar, nextChange, sun } = report();
  assert.deepEqual([o.atZuluMs, o.category, o.visibility, o.weather, o.ceilingFt, o.sky, o.altimeter, o.temperatureC],
    [z('22T06:00'), 'LIFR', '1/2', ['FG'], null, 'SCT045', '30.02', 6]);
  assert.deepEqual([o.wind, o.runway, o.headwindKt, o.crosswindKt], [{ calm: false, from: 40, kt: 4, gustKt: null }, '05', 4, -1]);
  assert.match(metar, /^METAR LTAG 220600Z /);
  assert.deepEqual(nextChange, { atZuluMs: z('22T07:10'), text: 'P6SM' });
  assert.equal(new Date(sun.setZuluMs).toISOString().slice(0, 16), '2026-12-22T14:25');
  assert.equal(new Date(sun.riseZuluMs).toISOString().slice(0, 13), '2026-12-23T04');
});

test('24 hours from this one: the runway into each wind, clouds with tops, fog, night, a chance', () => {
  const { hours } = report();
  assert.equal(hours.length, 24);
  assert.equal(hours[0].atZuluMs, z('22T06:00'));
  assert.deepEqual(hours.slice(0, 3).map(h => h.category), ['LIFR', 'LIFR', 'VFR']);
  assert.deepEqual([hours[0].fogTopFt, hours[3].fogTopFt], [400, null]);
  assert.deepEqual(hours[3].clouds, [{ cover: 'SCT', baseFt: 4500, topFt: 5800 }]);
  assert.deepEqual([hours[3].light, hours[10].light], ['DAY', 'NIGHT']);
  const rain = hours[15];
  assert.deepEqual([rain.category, rain.runway, rain.wind.gustKt, rain.ceilingFt, rain.visibility, rain.headwindKt, rain.crosswindKt],
    ['MVFR', '23', 24, 2500, '3', 11, 14]);
  assert.deepEqual([rain.ft6500, rain.fl260], [{ from: 60, kt: 12 }, { from: 300, kt: 35 }]);
  assert.equal(hours[20].chance, null);
  assert.deepEqual(hours[21].chance, { kind: 'PROB30', category: 'IFR', visibility: '1 1/2', visibilitySm: 1.5, weather: ['RA', 'BR'] });
});

test('hours the forecast does not cover are empty, and so is everything without a forecast or an observation', () => {
  const cut = report({ source: source({ untilZuluMs: z('22T20:25'), segments: [forecast().segments[0]], chances: [] }) });
  assert.deepEqual([cut.hours[14] === null, cut.hours[15]], [false, null]);
  const none = report({ source: { forecast: null, simWeather: null }, official: null });
  assert.ok(none.hours.every(h => h === null));
  assert.deepEqual([none.observation, none.metar, none.taf, none.nextChange], [null, null, null, null]);
});

test('the area forecast at the six-hourly times, above sea level', () => {
  const area = areaForecast(source(), NOW);
  assert.deepEqual(area.map(a => a.atZuluMs), [z('22T06:00'), z('22T12:00'), z('22T18:00'), z('23T00:00')]);
  assert.deepEqual(area[0], { atZuluMs: z('22T06:00'), fl260: { from: 300, kt: 35 }, ft6500: { from: 60, kt: 12 }, clouds: { baseFt: 4700, topFt: 6100 } });
  assert.deepEqual(area[3].clouds, { baseFt: 2700, topFt: 14_800 });
  assert.equal(areaForecast({ forecast: null, simWeather: null }, NOW)[0].fl260, null);
});

function wired() {
  const s = { now: NOW, wall: z('22T15:55'), source: 'MISSION', off: {}, answer: { ok: true, seq: 1 }, sent: [], warned: [] };
  const world = { places: { LTAG: { facts: { atis: { state: 'ON_AIR', values: { letter: 'K', text: 'T', key: 'k', observedAt: 1, offAirAt: null } } } },
    'LTAG/05': { facts: { runwayUse: { state: 'BOTH', values: { use: 'BOTH', approach: null } } } } } };
  const reports = buildReports({
    directory: { fieldIds: () => ['LTAG'], endsOfField: () => ['LTAG/05', 'LTAG/23'], calmWindEnd: () => 'LTAG/05', approachesOf: () => ['ILS'], windUseOf: () => 'BOTH',
      endGeometry: (end) => ({ headingTrue: end.endsWith('05') ? 52.7 : 232.7 }) },
    atis: { airportOf: () => AIRPORT, officialOf: () => ({ observedAt: z('22T06:00'), observation }), offReasons: () => s.off,
      frequencies: { mhzOf: () => ({ uhf: 251, vhf: null }) }, weather: { weather: () => null } },
    store: { world: () => world }, theaterContext: { entry: () => ({ utcOffsetHours: 3 }) }, wallClock: { now: () => s.wall },
    missionClock: { now: () => s.now, get source() { return s.source; } }, log: { warn: (text, more) => s.warned.push(more.reason) },
  });
  const sot = { get: async () => ({ state: 'OK', value: forecast(), asOf: 'x' }), subscribe: (topics, handlers) => { handlers.onState('LIVE'); return { close() {} }; },
    send: async (domain, item, body) => { s.sent.push({ domain, item, body }); return s.answer; } };
  return { s, reports, sot };
}

test('sent when it says something new, not every time; tried again after a refusal; never without mission time', async () => {
  const { s, reports, sot } = wired();
  const { ticker, follower } = reports;
  await ticker.tick();
  assert.equal(s.sent.length, 0, 'no SOT yet');
  follower.start(sot);
  await new Promise(resolve => setImmediate(resolve));
  await ticker.tick();
  const [{ domain, item, body }] = s.sent;
  assert.deepEqual([domain, item, body.op, body.value.atZuluMs, body.value.offsetMs], ['weather', 'fields', 'set', s.now, s.now - s.wall]);
  assert.deepEqual([body.value.fields.LTAG.atis.letter, body.value.fields.LTAG.utcOffsetHours], ['K', 3]);
  assert.ok(body.value.fields.LTAG.taf);
  s.now += 10_000; s.wall += 10_000;
  await ticker.tick();
  assert.equal(s.sent.length, 1, 'nothing new');
  s.off = { LTAG: 'NO_FREQUENCY' }; s.answer = { ok: false, status: 0, error: 'unreachable' };
  await ticker.tick(); await ticker.tick();
  assert.equal(s.sent.length, 3, 'tried again');
  assert.deepEqual(s.warned, ['0 unreachable']);
  assert.deepEqual([s.sent[2].body.value.fields.LTAG.atis.letter, s.sent[2].body.value.fields.LTAG.atis.off], [null, 'NO_FREQUENCY']);
  s.source = 'WALL';
  await ticker.tick();
  assert.equal(s.sent.length, 3);
  follower.stop();
});
