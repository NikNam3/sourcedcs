'use strict';

// Where the ship will be, as the ways of the aircraft crc-sync flies round her ask for it. Pure.
//   framesOf({ route, her, now }) -> (at) => { lat, lon, courseDeg } | null     along her Route (planner.js) while she is steered by one, moved over by as
//                              much as she is off it now, on the course her formation has (route-reads.js axisAt: that of the next
//                              launch or recovery, so the pattern does not go round with her every turn), by hand on her own; null beyond its end. Without
//                              a route: straight on as she sails

const { projectPos } = require('../../geo.js');
const { poseAt, axisAt } = require('../route-reads.js');

const HOUR_MS = 3_600_000;
const M_PER_NM = 1852;

function straightOn(her, now) {
  return (at) => {
    const [lat, lon] = projectPos(her.lat, her.lon, her.courseDeg, her.kt * (at - now) / HOUR_MS * M_PER_NM);
    return { lat, lon, courseDeg: her.courseDeg };
  };
}

function framesOf({ route, her, now }) {
  const planned = route && poseAt(route, now);
  if (!planned) return straightOn(her, now);
  const [dLat, dLon] = [her.lat - planned.lat, her.lon - planned.lon];
  return (at) => {
    const pose = poseAt(route, at);
    return pose && { lat: pose.lat + dLat, lon: pose.lon + dLon, courseDeg: (route.legs.length ? axisAt(route, at) : null) ?? pose.courseDeg };
  };
}

module.exports = { framesOf };
