'use strict';

// The wind at her deck, out of the mission's weather. Pure. DCS's wind grows with height near the sea faster than the straight line
// between the mission's winds (src/wind.js), so the ground wind is taken with the share that was measured (tuning.js).

const { MS_PER_KT } = require('../../units');
const { windAt } = require('../../wind.js');
const { norm } = require('../../flight-runtime/nav.js');
const { SHIP } = require('../tuning.js');

/** @param {object|null} weather sim.weather's value @returns {Wind|null} wind-course.js's; null while the weather is unknown */
function deckAir(weather) {
  if (!weather?.wind || !weather.aloft) return null;
  const { eastKt, northKt } = windAt(weather, 0);
  return {
    fromDeg: norm(Math.atan2(-eastKt, -northKt) * 180 / Math.PI),
    kt: Math.hypot(eastKt, northKt) * SHIP.deckAirShare,
    gustKt: (weather.wind.turbulenceMps ?? 0) / MS_PER_KT * SHIP.deckAirShare,
  };
}

module.exports = { deckAir };
