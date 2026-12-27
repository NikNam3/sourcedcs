'use strict';

// The places a ship is ordered to sail through, and how fast to each: what DCS is told (design §5a, measured 2026-12-25). Pure. For the
// carrier, and for an escort near her station; one farther off gets her way from escort-way.js.
//   - near ones at AHEAD_SEC, so that she follows a turn; then the corners of the next hours, so that she sails on if crc-sync stops
//   - while the deck is open straight ahead only, to where the leg must end: with a turn in her route she would begin it early
//   - behind on the track she is told to be faster, ahead slower. The distance to the next place is never the measure: that made her
//     sail an extra circle
// Point { lat, lon, kt }. The first one is `AHEAD_SEC[0]` ahead; where she is now DCS knows better (dcs-ship-lua.js).

const { MINUTE_MS } = require('../flight/ship/limits.js');
const { haversineM } = require('../geo.js');
const { SHIP } = require('./tuning.js');
const { RAD } = require('./track.js');
const { planeAt } = require('./plane.js');
const { aimAt } = require('./route-reads.js');
const { stationAt } = require('./stations.js');

const AHEAD_SEC = Object.freeze([30, 45, 60, 80, 100, 130, 160, 200]); // measured with these
const TAIL_MIN = 120;        // local: so long she sails on without crc-sync
const ARC_NM = 45 * RAD * SHIP.turnRadiusNm; // an arc of the tail in parts of 45 degrees
const { min: SLOWEST, max: FASTEST } = SHIP.escortKt;
const HOUR_MS = 3_600_000;

const nmBetween = (a, b) => haversineM(a.lat, a.lon, b.lat, b.lon) / 1852;
const inLimits = (kt) => Math.min(FASTEST, Math.max(SLOWEST, kt));
const lastAhead = (now) => now + AHEAD_SEC.at(-1) * 1000;

/** The moments of the tail. While the deck is open one: the end of the leg, for the carrier and for whoever sails beside her. */
function tailTimes(route, now) {
  const from = lastAhead(now);
  const until = now + TAIL_MIN * MINUTE_MS;
  const on = route.segments.find(s => now >= s.fromAt && now < s.toAt);
  if (on?.isDeckLeg) {
    const end = Math.min(until, route.legs[on.leg]?.mustTurnAt ?? on.toAt);
    return end > from ? [end] : [];
  }
  const out = [];
  for (const s of route.segments) {
    if (s.toAt <= from || s.fromAt >= until) continue;
    const parts = s.kind === 'S' ? 1 : Math.ceil(s.nm / ARC_NM);
    for (let i = 1; i <= parts; i++) out.push(Math.round(s.fromAt + (s.toAt - s.fromAt) * i / parts) - (i === parts ? 1 : 0));
  }
  return out.filter(at => at > from && at <= until);
}

/** Points through the places at `times`, each at the speed that is there in time, from `from` at `now`; `more` knots on top. */
function through(places, times, from, now, more = 0) {
  let [last, at] = [from, now];
  return places.map((p, i) => {
    const kt = nmBetween(last, p) / ((times[i] - at) / HOUR_MS) + more;
    [last, at] = [p, times[i]];
    return { lat: p.lat, lon: p.lon, kt: inLimits(kt) };
  });
}

/** How far she is behind the place that is hers, along its way. */
function behindNm(here, next, ship) {
  const plane = planeAt(ship);
  const [a, b] = [plane.toXY(here), plane.toXY(next)];
  const nm = Math.hypot(b.x - a.x, b.y - a.y);
  return nm < 1e-9 ? 0 : (a.x * (b.x - a.x) + a.y * (b.y - a.y)) / nm;
}

/**
 * @param {object} q
 * @param {Route} q.route @param {number} q.now @param {{ lat, lon }} q.ship where she is
 * @param {Station} [q.station] an escort's (stations.js); none: the carrier herself
 * @returns {Point[]|null} null where the route says nothing any more
 */
function pointsOnRoute({ route, now, ship, station }) {
  const placeAt = station ? (at) => stationAt(route, station, at, now) : (at) => aimAt(route, now, at);
  const here = placeAt(now);
  const near = AHEAD_SEC.map(s => now + s * 1000);
  const places = near.map(placeAt);
  if (!here || places.some(p => !p)) return null;
  const tail = tailTimes(route, now).map(at => [at, placeAt(at)]).filter(([, p]) => p);
  return [...through(places, near, here, now, behindNm(here, places[0], ship) * SHIP.ktPerNmBehind),
    ...through(tail.map(([, p]) => p), tail.map(([at]) => at), places.at(-1), near.at(-1))];
}

module.exports = { AHEAD_SEC, pointsOnRoute, tailTimes, through, inLimits, nmBetween };
