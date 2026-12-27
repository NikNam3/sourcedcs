'use strict';

// Where an escort belongs (design §5, "Stations" and "Turning"). Pure.
//   Station { bearingDeg, nm, from }   from the carrier. `from` AXIS: the bearing is right of the course for flying, so the
//        whole formation turns together: the same arc at the same moment, the same track shifted, nobody crosses. `from`
//        HEADING: right of the carrier's own heading, for the plane guard, who stays astern in a turn too (design §5a)
// How many ships there are and who has which station is the caller's.

const { planeAt } = require('./plane.js');
const { SHIP } = require('./tuning.js');
const { RAD } = require('./track.js');
const { norm } = require('../flight-runtime/nav.js');
const { aimAt, axisAt } = require('./route-reads.js');

const LOOK_MS = 15_000; // between the two places that a station's own course and speed come from
const HOUR_MS = 3_600_000;

/** The place of a station on a carrier that is at `guide` { lat, lon, courseDeg }. */
function placeOf(guide, axisDeg, station) {
  const bearing = ((station.from === 'HEADING' ? guide.courseDeg : axisDeg) + station.bearingDeg) * RAD;
  return planeAt(guide).toLatLon({ x: station.nm * Math.sin(bearing), y: station.nm * Math.cos(bearing) });
}

/**
 * Where the station is at `at`, and how it moves.
 * @param {Route} route @param {Station} station @param {number} at
 * @param {number} [now] the moment an order is given (route-reads.js aimAt); `at` by itself
 * @returns {{ lat, lon, courseDeg, kt }|null} null where the route says nothing
 */
function stationAt(route, station, at, now = at) {
  const placeAt = (when) => {
    const guide = aimAt(route, now, when);
    return guide && placeOf(guide, axisAt(route, Math.min(when, deckEnd(route, now))), station);
  };
  const here = placeAt(at);
  const next = placeAt(at + LOOK_MS);
  if (!here || !next) return null;
  const { x, y } = planeAt(here).toXY(next);
  return { ...here, courseDeg: norm(Math.atan2(x, y) / RAD), kt: Math.hypot(x, y) / LOOK_MS * HOUR_MS };
}

/** Until when the formation does not turn, asked at `now`: the last moment of the leg she is on. */
function deckEnd(route, now) {
  const leg = route.legs.find(l => now >= l.startAt && now < l.closeAt);
  return leg ? leg.closeAt - 1 : Infinity;
}

/** About how long an escort needs to a station `offNm` away; 0 in station. */
const minutesOff = (offNm) => (offNm <= SHIP.inStationNm ? 0 : Math.ceil(offNm / SHIP.planClosingKt * 60));

module.exports = { LOOK_MS, placeOf, stationAt, minutesOff };
