'use strict';

// What one escort steers now (human: every ship is steered by herself). Pure: asked again every few seconds from where all ships
// really are, as in the DCS tests (design §5a). She makes the way of her station, plus what closes the distance to it, plus what
// keeps her clear of the others. In station that is the carrier's own course and speed, so all turn at the same moment.
//
// While the deck is open, or would open before she is through, she does not cross the approach or the departure path: she runs
// beside it until it closes (state page S3, S4). On it already, she goes on and clears it.

const { norm } = require('../flight-runtime/nav.js');
const { MINUTE_MS } = require('../flight/ship/limits.js');
const { planeAt } = require('./plane.js');
const { SHIP } = require('./tuning.js');
const { RAD } = require('./track.js');
const { aimAt } = require('./route-reads.js');
const { stationAt, minutesOff } = require('./stations.js');
const { isInFairway, crossesFairway } = require('./fairway.js');

const THERE_NM = 0.02;     // nearer than this nothing is closed any more
const CLOSE_PER_NM = 20;   // knots for each NM off, up to closingKt (local, measured with it)
const APART_KT = 16;       // the most one ship pushes another away with (local)
const ASIDE = 0.6;         // of it to one side, so that two that meet head on pass each other
const SLOWEST_TURNING = 0.3;

const vector = (deg, kt) => ({ x: kt * Math.sin(deg * RAD), y: kt * Math.cos(deg * RAD) });

const isDeckBusy = (route, now, forMin) => Object.values(route.windows)
  .some(w => w.startAt !== undefined && w.startAt < now + forMin * MINUTE_MS && w.endAt > now);

/** What the others push her with; each is `{ lat, lon, isGuide }`, `isGuide` the carrier. */
function apart(plane, others) {
  let [x, y] = [0, 0];
  for (const o of others) {
    const at = plane.toXY(o);
    const nm = Math.hypot(at.x, at.y);
    const least = o.isGuide ? SHIP.holdOffGuideNm : SHIP.holdOffNm;
    if (nm >= least || nm < 1e-6) continue;
    const push = APART_KT * (1 - nm / least) / nm;
    x += push * (-at.x + at.y * ASIDE);
    y += push * (-at.y - at.x * ASIDE);
  }
  return { x, y };
}

/**
 * @param {object} q
 * @param {{ lat, lon, headingDeg, kt }} q.escort @param {Station} q.station stations.js's
 * @param {Array<{ lat, lon, isGuide?: boolean }>} q.others every other ship of the group
 * @param {Route} q.route the carrier's @param {number} q.now @param {number} q.deckDeg
 * @param {number} [q.asked] the moment an order for `now` is given: while the deck is open then, nothing turns (route-reads.js aimAt)
 * @returns {{ courseDeg, kt, offNm, minutes, isWaiting }|null} `minutes` to her station; null where the route says nothing
 */
function steerEscort({ escort, station, others, route, now, asked = now, deckDeg }) {
  const guide = aimAt(route, asked, now);
  const target = stationAt(route, station, now, asked);
  if (!guide || !target) return null;
  const plane = planeAt(escort);
  const to = plane.toXY(target);
  const offNm = Math.hypot(to.x, to.y);
  const minutes = minutesOff(offNm);
  const isWaiting = minutes > 0 && isDeckBusy(route, now, minutes) && !isInFairway(guide, deckDeg, escort)
    && crossesFairway(guide, deckDeg, escort, target);

  const own = isWaiting ? vector(guide.courseDeg, guide.kt) : vector(target.courseDeg, target.kt);
  const close = isWaiting || offNm < THERE_NM ? 0 : Math.min(SHIP.closingKt, offNm * CLOSE_PER_NM) / offNm;
  const push = apart(plane, others);
  const [x, y] = [own.x + to.x * close + push.x, own.y + to.y * close + push.y];
  const courseDeg = norm(Math.atan2(x, y) / RAD);
  const turning = Math.max(SLOWEST_TURNING, Math.cos((courseDeg - escort.headingDeg) * RAD));
  return { courseDeg, kt: Math.min(SHIP.escortKt.max, Math.max(SHIP.escortKt.min, Math.hypot(x, y) * turning)), offNm, minutes, isWaiting };
}

module.exports = { steerEscort };
