'use strict';

// A ship's planned way as her Positions are shown it: what she turns to and when. Pure.
//   trackOf(route) -> [{ fromAt, toAt, turn, courseDeg, kt, at }]   one for each straight and each turn, in time order; [] without a route
//     turn       'L', 'R' or null: straight on · courseDeg: at its end, true · at: { lat, lon } where it begins

const { step } = require('../../../ship/track.js');

function trackOf(route) {
  return (route?.segments ?? []).filter(s => s.toAt > s.fromAt).map(({ kind, fromAt, toAt, from, nm, kt }) => ({
    fromAt, toAt, turn: kind === 'S' ? null : kind, courseDeg: Math.round(step({ x: 0, y: 0, h: from.courseDeg }, kind, nm).h) % 360, kt: Math.round(kt),
    at: { lat: Number(from.lat.toFixed(4)), lon: Number(from.lon.toFixed(4)) },
  }));
}

module.exports = { trackOf };
