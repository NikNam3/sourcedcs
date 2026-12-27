'use strict';

// What every escort is ordered: near her station she sails with it (ship-points.js); farther off, her way there as she would really sail it
// (measured, design §5a): all of them are sailed ahead together with escort-steer.js, a few seconds at a time, turning and speeding
// up no faster than DCS's ships, and the places she comes to are her points. Pure; asked again with every order.

const { norm } = require('../flight-runtime/nav.js');
const { SHIP } = require('./tuning.js');
const { step } = require('./track.js');
const { planeAt } = require('./plane.js');
const { aimAt } = require('./route-reads.js');
const { stationAt, LOOK_MS } = require('./stations.js');
const { steerEscort } = require('./escort-steer.js');
const { AHEAD_SEC, pointsOnRoute, tailTimes, through } = require('./ship-points.js');

const STEP_SEC = 5; // as in the DCS test
const toward = (from, to, most) => from + Math.max(-most, Math.min(most, to - from));

/** The escort `sec` later, answering `order` as fast as a ship of DCS can. */
function sailed(escort, order, sec) {
  const by = norm(order.courseDeg - escort.headingDeg + 180) - 180;
  const headingDeg = norm(escort.headingDeg + toward(0, by, SHIP.escortTurnDegPerMin * sec / 60));
  const kt = toward(escort.kt, order.kt, SHIP.escortKtPerMin * sec / 60);
  return { ...planeAt(escort).toLatLon(step({ x: 0, y: 0, h: headingDeg }, 'S', kt * sec / 3600)), headingDeg, kt };
}

/** Does the route, asked at `now`, still say where a station is at `at` and how it moves? */
const isKnown = (route, now, at) => aimAt(route, now, now) !== null && aimAt(route, now, at + LOOK_MS) !== null;

/** What each steers at `at`, for an order given at `now`. */
function steerAll(ships, { stations, route, now, at, deckDeg }) {
  const guide = { ...aimAt(route, now, at), isGuide: true };
  return Object.fromEntries(Object.entries(ships).map(([id, escort]) => [id, steerEscort({ escort, station: stations[id],
    others: [guide, ...Object.entries(ships).filter(([other]) => other !== id).map(([, o]) => o)], route, now: at, asked: now, deckDeg })]));
}

/** What each does now: { offNm, minutes, isWaiting } by id; `{}` where the route says nothing. As escortWays, of which it is the first step. */
function escortsNow({ escorts, stations, route, now, deckDeg }) {
  const known = Object.fromEntries(Object.entries(escorts).filter(([id]) => stations[id]));
  return isKnown(route, now, now) ? steerAll(known, { stations, route, now, at: now, deckDeg }) : {};
}

/** Where she sails on to after the last near place: to her station, or beside the carrier while she waits for the deck to close. */
function tailOf(route, now, station, last, isWaiting) {
  const from = now + AHEAD_SEC.at(-1) * 1000;
  const guide = aimAt(route, now, from);
  const beside = planeAt(guide).toXY(last);
  const placeAt = isWaiting ? (at) => { const g = aimAt(route, now, at); return g && planeAt(g).toLatLon(beside); } : (at) => stationAt(route, station, at, now);
  const all = tailTimes(route, now).map(at => [at, placeAt(at)]).filter(([, p]) => p);
  return through(all.map(([, p]) => p), all.map(([at]) => at), last, from);
}

/**
 * @param {object} q
 * @param {Object<string, { lat, lon, headingDeg, kt }>} q.escorts by id, where they are; one that is not seen is left out
 * @param {Object<string, Station>} q.stations by id, for each of them (flight/ship/formations.js placesOf)
 * @param {Route} q.route the carrier's @param {number} q.now @param {number} q.deckDeg
 * @returns {Object<string, { points, offNm, minutes, isWaiting }>} by id; `{}` where the route says nothing any more
 */
function escortWays({ escorts, stations, route, now, deckDeg }) {
  const known = Object.fromEntries(Object.entries(escorts).filter(([id]) => stations[id]));
  if (!isKnown(route, now, now + AHEAD_SEC.at(-1) * 1000)) return {};
  const first = steerAll(known, { stations, route, now, at: now, deckDeg });
  const isNear = (id) => first[id].offNm < SHIP.offStationNm;
  const places = Object.fromEntries(Object.keys(known).map(id => [id, []]));
  if (!Object.keys(known).every(isNear)) {
    let ships = known;
    for (let sec = 0; sec < AHEAD_SEC.at(-1); sec += STEP_SEC) {
      const orders = sec === 0 ? first : steerAll(ships, { stations, route, now, at: now + sec * 1000, deckDeg });
      ships = Object.fromEntries(Object.entries(ships).map(([id, s]) => [id, sailed(s, orders[id], STEP_SEC)]));
      if (AHEAD_SEC.includes(sec + STEP_SEC)) for (const [id, s] of Object.entries(ships)) places[id].push(s);
    }
  }
  return Object.fromEntries(Object.entries(known).map(([id, escort]) => {
    const { offNm, minutes, isWaiting } = first[id];
    const points = isNear(id) ? pointsOnRoute({ route, now, ship: escort, station: stations[id] })
      : [...through(places[id], AHEAD_SEC.map(s => now + s * 1000), escort, now), ...tailOf(route, now, stations[id], places[id].at(-1), isWaiting)];
    return [id, { points, offNm, minutes, isWaiting }];
  }));
}

module.exports = { escortWays, escortsNow };
