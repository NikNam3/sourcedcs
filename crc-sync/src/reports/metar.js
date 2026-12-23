'use strict';

// The METAR of a field's official observation (atis/official-observations.js: the same one the ATIS says), FMH-1's order.
// No dew point: DCS has no humidity, and an unknown one is left out after the slash. Pure.

const { pad, dayTime, windCode, visibilityCode, weatherCodes, skyCode } = require('./codes.js');

const temperature = (c) => (c < 0 ? 'M' : '') + pad(Math.abs(c), 2);

function metarText(icao, { observedAt, observation: o }) {
  return ['METAR', icao, `${dayTime(observedAt)}Z`, windCode(o.wind), visibilityCode(o.visibility), ...weatherCodes(o.presentWeather),
    skyCode(o.sky), `${temperature(o.temperatureC)}/`, `A${pad(Math.round(o.altimeterInHg * 100), 4)}`].join(' ');
}

module.exports = { metarText };
