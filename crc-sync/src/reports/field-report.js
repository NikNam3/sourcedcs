'use strict';

// What the weather page shows of one field (the SOT's weather.fields; design §8). Every number and code is worked out
// here, the page only lays them out: the observation with its METAR, the ATIS as it is on the air, the TAF, and the next 24 hours
// of the forecast by the hour. Wind and runways are true. An hour the forecast does not cover is null. Pure.

const { endsIntoWind } = require('../flight/suggest/into-wind.js');
const { daylight, sunTimes } = require('../flight/sun.js');
const { reportableHeightFt } = require('../sim/field-weather.js');
const { category, miles, skyCode, tens, weatherCodes } = require('./codes.js');
const { chanceAt, forecastAt, forecastWeather } = require('./forecast-at.js');
const { metarText } = require('./metar.js');
const { tafOf } = require('./taf.js');
const { windComponents } = require('./wind-components.js');

const HOUR_MS = 3_600_000;
const HOURS = 24;
const FT_PER_M = 3.28084;
const KT_PER_MPS = 1.94384;

const aboveField = (m, elevM) => Math.round(((m - elevM) * FT_PER_M) / 100) * 100;
const aloft = ({ fromDegTrue, speedMps }) => ({ from: Number(tens(fromDegTrue)), kt: Math.round(speedMps * KT_PER_MPS) });

/** Wind, visibility, weather, sky and altimeter as the page's cells, with the runway they are for. */
function cells(observation, end) {
  const { wind, visibility, sky } = observation;
  return {
    category: category(observation),
    wind: { calm: wind.calm, from: Number(tens(wind.fromTrue)), kt: wind.speedKt, gustKt: wind.gustKt },
    runway: end && end.id,
    ...(end ? windComponents({ fromDeg: wind.fromTrue, speedKt: wind.speedKt, gustKt: wind.gustKt }, end.headingTrue) : { headwindKt: null, crosswindKt: null }),
    visibility: miles(visibility),
    visibilitySm: visibility.sm,
    weather: weatherCodes(observation.presentWeather),
    ceilingFt: sky.ceilingFt,
    sky: skyCode(sky),
    altimeter: observation.altimeterInHg.toFixed(2),
    temperatureC: observation.temperatureC,
  };
}

/** The cloud over the field for the side view, heights above the field, and the top of a fog the field is in. */
function heights(weather, observation, elevM) {
  const inFog = observation.presentWeather.some(kind => kind === 'FOG' || kind === 'MIST');
  return {
    clouds: weather.sky.layers.filter(l => l.baseM + l.thicknessM > elevM)
      .map(l => ({ cover: l.cover, baseFt: l.baseM > elevM ? reportableHeightFt((l.baseM - elevM) * FT_PER_M) : 0, topFt: aboveField(l.baseM + l.thicknessM, elevM) })),
    fogTopFt: inFog ? aboveField(weather.fog.thicknessM, elevM) : null,
  };
}

function hourOf(source, field, ends, calmWindEnd, at) {
  const observation = forecastAt(source, field, at);
  if (!observation) return null;
  const weather = forecastWeather(source, at);
  const { wind } = observation;
  const into = endsIntoWind({ ends: ends.map(e => ({ end: e.id, headingTrue: e.headingTrue })), windFromTrue: wind.fromTrue, speedKt: wind.speedKt, calmWindEnd });
  const runway = into.find(id => ends.find(e => e.id === id).windUse !== 'DEPARTURES'); // where one lands
  const chance = source.forecast.chances.find(c => c.fromZuluMs < at + HOUR_MS && c.untilZuluMs > at);
  const maybe = chance && chanceAt(source, field, chance);
  return {
    atZuluMs: at,
    ...cells(observation, ends.find(e => e.id === runway) ?? null),
    ...heights(weather, observation, field.elevM),
    light: daylight(field.lat, field.lon, at),
    ft6500: weather.aloft ? aloft(weather.aloft.at2000) : null,
    fl260: weather.aloft ? aloft(weather.aloft.at8000) : null,
    chance: maybe ? { kind: chance.kind, category: category(maybe), visibility: miles(maybe.visibility), visibilitySm: maybe.visibility.sm, weather: weatherCodes(maybe.presentWeather) } : null,
  };
}

/** The first sunrise and sunset after `from`, or null in a polar day or night. */
function sunAfter(field, from) {
  const days = [0, 1].map(d => sunTimes(field.lat, field.lon, from + d * 24 * HOUR_MS));
  const after = (key) => days.map(day => day[key]).find(ms => ms > from) ?? null;
  return { riseZuluMs: after('riseMs'), setZuluMs: after('setMs') };
}

/**
 * @param {object} i
 * @param {string} i.icao
 * @param {{ name: string, elev: number, lat: number, lon: number }} i.airport the mission picture's airport
 * @param {Array<{ id: string, headingTrue: number, approaches: string[], windUse?: string }>} i.ends the field's runway ends ("05")
 * @param {string|null} i.calmWindEnd
 * @param {string[]} i.inUse the ends aircraft land on now, by id
 * @param {{ observedAt: number, observation: object }|null} i.official
 * @param {{ letter, text, uhf, vhf, off }} i.atis `off` why it is off the air, or null
 * @param {{ forecast: object|null, simWeather: object|null }} i.source
 * @param {number|null} i.utcOffsetHours the theater's, for the local time
 * @param {number} i.now mission Zulu ms
 */
function fieldReport({ icao, airport, ends, calmWindEnd, inUse, official, atis, source, utcOffsetHours, now }) {
  const field = { elevM: airport.elev ?? 0, lat: airport.lat, lon: airport.lon };
  const from = Math.floor(now / HOUR_MS) * HOUR_MS;
  const taf = tafOf(icao, source, field, now);
  return {
    name: airport.name,
    utcOffsetHours,
    ends,
    observation: official && { atZuluMs: official.observedAt, ...cells(official.observation, ends.find(e => e.id === inUse[0]) ?? null) },
    metar: official && metarText(icao, official),
    nextChange: taf && taf.nextChange,
    taf: taf && taf.text,
    atis,
    sun: sunAfter(field, from),
    hours: Array.from({ length: HOURS }, (_, i) => hourOf(source, field, ends, calmWindEnd, from + i * HOUR_MS)),
  };
}

module.exports = { fieldReport, aloft };
