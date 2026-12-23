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

const FIT_PADDING_PX = 40;
function fitTo({ map }, { features }) {
  const points = features.flatMap(f => f.geometry.coordinates[0]), lons = points.map(p => p[0]), lats = points.map(p => p[1]);
  map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { padding: FIT_PADDING_PX, animate: false });
}

function drawAirspace(view) {
  const { map, show } = view;
  const now = new Date(missionNow()).toISOString().slice(11, 16).replace(':', '');
  const drawn = buildRadarAirspace(airspaceAreas(), airspaceRows(), { hats: flightHats(), show, now, worksAirports });
  for (const part of ['own', 'fills', 'lines', 'names']) map.getSource(`radar-${part}`).setData(drawn[part]);
  if (view.fitOwn && drawn.own.features.length) fitTo(view, drawn.own);
}

const radarViews = () => readyViews().filter(v => isRadarType(v.type));

/** Shows a new map the airspace its controller works, once: as soon as that is known, unless the controller has moved the map by then. */
export function fitOwnAirspace(view) { view.fitOwn = true; view.map.once('movestart', () => { view.fitOwn = false; }); drawAirspace(view); }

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
