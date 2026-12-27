'use strict';

// The route of a ship that is steered by hand (state page H2, H4): onto the ordered course, the short way round, and straight on. Pure. It is
// a Route like the planner's, so whatever reads one reads this one too (route-reads.js, stations.js, ship-points.js). It keeps no
// window and stays in no sea: that is what somebody took over. `trouble` is always null; how long until the edge is `edgeMinOf`'s.
// The escorts' axis stays where it was: a course by hand is no course for flying (state page F2).

const { norm } = require('../flight-runtime/nav.js');
const { MINUTE_MS } = require('../flight/ship/limits.js');
const { planeAt } = require('./plane.js');
const { SHIP } = require('./tuning.js');
const { RAD, step, minutesOf } = require('./track.js');
const { edgeMin } = require('./leg.js');

const ON_COURSE_DEG = 0.5; // so near she has no turn to make (local)

/**
 * @param {object} q
 * @param {number} q.now @param {{ lat, lon, headingDeg }} q.ship @param {{ courseDeg, kt }} q.order
 * @param {number|null} q.axisDeg the escorts' now (route-reads.js axisAt); null: they are laid out on the ordered course
 * @param {Array<{ id, startAt, endAt }>} [q.running] windows that run: the escorts keep clear of the approach for them
 * @returns {Route}
 */
function handRoute({ now, ship, order, axisDeg, running = [] }) {
  const plane = planeAt(ship);
  const { courseDeg, kt } = order;
  const by = norm(courseDeg - ship.headingDeg + 180) - 180;
  const segments = [];
  let pose = { x: 0, y: 0, h: norm(ship.headingDeg) };
  let t = now;
  const put = (kind, nm) => {
    const toAt = Math.round(t + minutesOf(nm, kt) * MINUTE_MS);
    segments.push({ kind, fromAt: t, toAt, from: { ...plane.toLatLon(pose), courseDeg: pose.h }, nm, kt, leg: 0, isDeckLeg: false });
    pose = step(pose, kind, nm);
    t = toAt;
  };
  if (Math.abs(by) > ON_COURSE_DEG) put(by > 0 ? 'R' : 'L', Math.abs(by) * RAD * SHIP.turnRadiusNm);
  pose.h = norm(courseDeg);
  put('S', kt * SHIP.idleAfterMin / 60);
  const axis = axisDeg ?? norm(courseDeg);
  const windows = Object.fromEntries(running.map(({ id, startAt, endAt }) => [id, { startAt, endAt, lateMin: 0, cutMin: 0, leg: null }]));
  return { plannedAt: now, middle: { lat: ship.lat, lon: ship.lon }, axisDeg: axis, readyDeg: axis, segments, legs: [], windows, trouble: null };
}

/** Minutes until she leaves her sea on `courseDeg` at `kt`; null while her sea is unknown. */
const edgeMinOf = (chart, ship, courseDeg, kt) => (chart && ship ? edgeMin(chart, { ...chart.plane.toXY(ship), h: courseDeg }, kt) : null);

module.exports = { handRoute, edgeMinOf };
