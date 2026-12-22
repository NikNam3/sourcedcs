'use strict';

// How METAR and TAF write what field-weather.js observes (FMH-1 chapter 12, NWSI 10-813). The page shows the same codes, so
// they have one home. Winds are true, in tens of degrees. Pure.

const { categoryOf } = require('./category.js');

const WEATHER = Object.freeze({ THUNDERSTORM: 'TSRA', RAIN: 'RA', SNOW: 'SN', SNOWSTORM: '+SN', FOG: 'FG', MIST: 'BR', DUST: 'DU' });
const FRACTIONS = Object.freeze({ 0.25: '1/4', 0.5: '1/2', 0.75: '3/4' });
const TAF_UNLIMITED_ABOVE_SM = 6;
const pad = (n, width) => String(n).padStart(width, '0');

/** A direction in tens of degrees, 010 to 360. */
const tens = (deg) => pad(Math.round(deg / 10) * 10 % 360 || 360, 3);

/** ddhhmm of a Zulu instant. */
function dayTime(ms) {
  const at = new Date(ms);
  return pad(at.getUTCDate(), 2) + pad(at.getUTCHours(), 2) + pad(at.getUTCMinutes(), 2);
}

function windCode({ calm, fromTrue, speedKt, gustKt }) {
  if (calm) return '00000KT';
  return `${tens(fromTrue)}${pad(speedKt, 2)}${gustKt === null ? '' : `G${pad(gustKt, 2)}`}KT`;
}

/** Miles as written: "1 1/2", "10", "M1/4" (below it). */
function miles({ sm, less }) {
  const whole = Math.floor(sm);
  const part = FRACTIONS[sm - whole];
  return (less ? 'M' : '') + [whole || null, part].filter(Boolean).join(' ');
}
const visibilityCode = (visibility) => `${miles(visibility)}SM`;
/** A forecast names no visibility above 6 SM. */
const forecastVisibilityCode = (visibility) => (visibility.sm > TAF_UNLIMITED_ABOVE_SM ? 'P6SM' : visibilityCode(visibility));

const weatherCodes = (presentWeather) => presentWeather.map(kind => WEATHER[kind]);

function skyCode(sky) {
  if (sky.obscured) return 'VV000';
  return sky.clear ? 'SKC' : sky.layers.map(l => l.cover + pad(Math.round(l.heightFt / 100), 3)).join(' ');
}

const category = (observation) => categoryOf(observation.visibility, observation.sky.ceilingFt);

module.exports = { pad, tens, dayTime, windCode, miles, visibilityCode, forecastVisibilityCode, weatherCodes, skyCode, category };
