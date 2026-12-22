'use strict';

// The area forecast, one for the map: the winds at the two heights DCS has (2,000 and 8,000 m, about 6,500 ft and FL260) and the
// lowest cloud base and highest top above sea level, at the six-hourly valid times. Null where the forecast does not reach. Pure.

const { forecastWeather } = require('./forecast-at.js');
const { aloft } = require('./field-report.js');

const VALID_EVERY_MS = 6 * 3_600_000;
const VALID_TIMES = 4;
const FT_PER_M = 3.28084;
const hundreds = (m) => Math.round((m * FT_PER_M) / 100) * 100;

function areaForecast(source, now) {
  const first = Math.floor(now / VALID_EVERY_MS) * VALID_EVERY_MS;
  return Array.from({ length: VALID_TIMES }, (_, i) => {
    const atZuluMs = first + i * VALID_EVERY_MS;
    const weather = forecastWeather(source, atZuluMs);
    if (!weather || !weather.aloft) return { atZuluMs, fl260: null, ft6500: null, clouds: null };
    const { layers } = weather.sky;
    const clouds = layers.length === 0 ? 'NIL' : {
      baseFt: hundreds(Math.min(...layers.map(l => l.baseM))), topFt: hundreds(Math.max(...layers.map(l => l.baseM + l.thicknessM))),
    };
    return { atZuluMs, fl260: aloft(weather.aloft.at8000), ft6500: aloft(weather.aloft.at2000), clouds };
  });
}

module.exports = { areaForecast };
