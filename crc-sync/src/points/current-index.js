'use strict';

// The point index (airspace/geometry/point-index.js) of the loaded mission, the squadron routes' fixes and the published
// points, rebuilt when one of them moves. Mission points away from the published place of their name are logged once per
// mission load: every picture made of one load shares its `waypoints` (sim/mission-picture.js).

const { buildPointIndex } = require('../airspace/geometry/point-index.js');

/**
 * @param {object} d
 * @param {() => object|null} d.missionData the loaded mission
 * @param {{ version(): string, routeFixes(): object[] }} d.airspaces src/airspace/areas.js
 * @param {{ version(): number, all(): object[] }} d.published points/published-points.js
 * @param {{ warn: Function }} d.log
 * @returns {() => object|null} the index, or null without a mission
 */
function createPointIndex({ missionData, airspaces, published, log }) {
  let key = null;
  let index = null;
  let loggedLoad = null;

  function logApart(waypoints) {
    if (!index.apart.length || waypoints === loggedLoad) return;
    loggedLoad = waypoints;
    log.warn('mission points more than 1 NM from the published point of their name', { count: index.apart.length,
      names: index.apart.map(({ name, nm }) => `${name} ${nm.toFixed(1)} NM`).join(', ') });
  }

  return () => {
    const md = missionData();
    if (!md) return null;
    const now = [md, airspaces.version(), published.version()];
    if (!key || now.some((part, i) => part !== key[i])) {
      key = now;
      index = buildPointIndex(md, airspaces.routeFixes(), published.all());
      logApart(md.waypoints);
    }
    return index;
  };
}

module.exports = { createPointIndex };
