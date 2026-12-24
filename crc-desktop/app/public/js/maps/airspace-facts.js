'use strict';

// What drawing the airspaces needs beside the server's areas and rows, on every type of map.

import { missionNow } from '../mission-clock.js';
import { facilityOfPosition, facilityTopology } from '../panels/efsp/facility-topology.js';

/** Is it a Position of a Facility that has airports? Its airspace is then approach airspace, else a sector. */
export function worksAirports(positionId) {
  const home = facilityOfPosition(positionId);
  return facilityTopology().some(f => f.facilityId === home && f.airports.length > 0);
}

/** The mission's time of day, `1845`. */
export const missionHhmm = () => new Date(missionNow()).toISOString().slice(11, 16).replace(':', '');
