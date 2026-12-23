'use strict';

// Keeps the airspace of every Center and Approach map as the server says it is: at each airspace frame, at a change of my Positions, at
// a switch, and once a minute because "hot within the hour" moves with the clock.

import { airspaceAreas, airspaceRows } from '../panels/airspace/airspace-store.js';
import { onEfspChanged } from '../panels/efsp/efsp-change-bus.js';
import { facilityOfPosition, facilityTopology } from '../panels/efsp/facility-topology.js';
import { flightHats } from '../panels/flight/flight-store.js';
import { missionNow } from '../mission-clock.js';
import { isRadarType } from './map-types.js';
import { buildRadarAirspace } from './radar-features.js';
import { paintRadarMap } from './radar-layers.js';
import { readyViews } from './views.js';

const MINUTE_MS = 60_000;

function worksAirports(positionId) {
  const home = facilityOfPosition(positionId);
  return facilityTopology().some(f => f.facilityId === home && f.airports.length > 0);
}

function drawAirspace({ map, show }) {
  const now = new Date(missionNow()).toISOString().slice(11, 16).replace(':', '');
  const drawn = buildRadarAirspace(airspaceAreas(), airspaceRows(), { hats: flightHats(), show, now, worksAirports });
  for (const part of ['own', 'fills', 'lines', 'names']) map.getSource(`radar-${part}`).setData(drawn[part]);
}

const radarViews = () => readyViews().filter(v => isRadarType(v.type));

/** After a switch, and when the map opens. */
export function drawRadarMap(view) { paintRadarMap(view); drawAirspace(view); }

function redraw() { radarViews().forEach(drawAirspace); }
let lastMinute = 0;
onEfspChanged(['airspace', 'positions', 'snapshot'], redraw);
// 'flights' carries my Positions as the flight wire knows them (flightHats), and is the beat the hour is looked at on.
let lastHats = '';
onEfspChanged('flights', () => {
  const hats = flightHats().join(), minute = Math.floor(missionNow() / MINUTE_MS);
  if (hats === lastHats && minute === lastMinute) return;
  lastHats = hats; lastMinute = minute;
  redraw();
});
