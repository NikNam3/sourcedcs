'use strict';

// The published points (docs/adr/0193): the SOT's points.published, the waypoints of the real AIRAC cycle, followed with
// sim/collection-follower.js and kept in memory. With no answer there are none, and an answer the sot-client marks `old`
// still serves. It only holds them: which place a name means is airspace/geometry/point-index.js's.
//   start(sot) / stop()   follow, stop following (app/sot-collections.js's followers)
//   all()                 the points in key order: `{ name, lat, lon, boundary, navaid, entry, exit }`, `navaid` what stands there or null; the last two are for the traffic's
//                         routes (src/traffic/draw-route.js), no frame has them
//   version()             rises when the points differ, never for the same points read again

const { followCollection } = require('../sim/collection-follower');

const DOMAIN = 'points';
const ITEM = 'published';

const pointOf = ({ key, record: { lat, lon, boundary, navaid = null, entry, exit } }) => ({ name: key, lat, lon, boundary, navaid, entry, exit });

/** @param {{ onChange: () => void }} d called when an answer changes the points */
function createPublishedPoints({ onChange }) {
  let follower = null;
  let points = [];
  let version = 0;

  /** @returns {boolean} whether `next` differs from the points kept */
  function keep(next) {
    if (JSON.stringify(next) === JSON.stringify(points)) return false;
    points = next;
    version += 1;
    return true;
  }

  function read(known) {
    if (keep(known.state === 'OK' ? known.value.map(pointOf) : [])) onChange();
  }

  return {
    start(sot) { follower = followCollection({ sot, domain: DOMAIN, item: ITEM, onAnswer: read }); },
    stop() { follower?.stop(); follower = null; keep([]); },
    all: () => points,
    version: () => version,
  };
}

module.exports = { createPublishedPoints };
