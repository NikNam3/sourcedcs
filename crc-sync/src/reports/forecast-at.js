'use strict';

// The forecast (the SOT's weather.forecast) at one field and moment, as an observer there would report it: the same
// observeField that makes the observations, over the forecast's weather of that moment, so there is one set of per-field
// rules. A segment without a weather is the running mission's own (sim.weather). Outside the forecast, or where the sky is
// unknown, there is none. Pure.

const { observeField } = require('../sim/field-weather.js');
const { fogAt } = require('../sim/fog-at.js');

const noMagnetic = () => null; // reports are true

/** The forecast's weather over the map at `at`, its fog that of the moment, or null. */
function forecastWeather({ forecast, simWeather }, at) {
  if (!forecast || at < forecast.segments[0].fromZuluMs || at >= forecast.untilZuluMs) return null;
  const segment = forecast.segments.findLast(s => s.fromZuluMs <= at);
  const weather = segment.weather ?? simWeather;
  if (!weather || weather.sky.state !== 'OK') return null;
  return { dust: null, ...weather, fog: fogAt(weather.fog, at) };
}

/** What the field would report then, or null. */
function forecastAt(source, field, at) {
  const weather = forecastWeather(source, at);
  return weather && observeField(weather, field, noMagnetic);
}

/** The same with a chance's fog lying over it: what a PROB30 or TEMPO group says. */
function chanceAt(source, field, chance) {
  const weather = forecastWeather(source, chance.fromZuluMs);
  if (!weather) return null;
  return observeField({ ...weather, fog: { visibilityM: chance.visibilityM, thicknessM: chance.thicknessM } }, field, noMagnetic);
}

module.exports = { forecastWeather, forecastAt, chanceAt };
