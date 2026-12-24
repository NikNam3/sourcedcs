'use strict';

// Keeps the airspace, the airways and the minimum altitudes of every Center and Approach map as the server says they are: at each airspace frame, when the
// charts come, at a change of my Positions, at a switch, and once a minute because "hot within the hour" moves with the clock.

import { airspaceAreas, airspaceRows } from '../panels/airspace/airspace-store.js';
import { onEfspChanged } from '../panels/efsp/efsp-change-bus.js';
import { facilityOfPosition, facilityTopology } from '../panels/efsp/facility-topology.js';
import { flightHats } from '../panels/flight/flight-store.js';
import { missionNow } from '../mission-clock.js';
import { getActiveRadars } from '../picture.js';
import { approachRadars } from './approach-radars.js';
import { chartFeatures, chartsOf, onCharts } from './charts.js';
import { isRadarType } from './map-types.js';
import { airwayLines, chartOutlines } from './radar-charts.js';
import { buildRadarAirspace } from './radar-features.js';
import { minimumFeatures } from './radar-minimums.js';
import { paintRadarMap } from './radar-layers.js';
import { readyViews } from './views.js';

const MINUTE_MS = 60_000;

function worksAirports(positionId) {
  const home = facilityOfPosition(positionId);
  return facilityTopology().some(f => f.facilityId === home && f.airports.length > 0);
}

const FIT_PADDING_PX = 40;
/** Of my airspace, what a new map is opened on: on a Facility's own map that Facility's, whatever else I hold. */
export const airspaceToFit = (features, facility) => (facility ? features.filter(f => f.properties.owners.some(p => facilityOfPosition(p) === facility)) : features);
function fitTo({ map }, features) {
  const points = features.flatMap(f => f.geometry.coordinates[0]), lons = points.map(p => p[0]), lats = points.map(p => p[1]);
  map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { padding: FIT_PADDING_PX, animate: false });
}

function drawAirspace(view) {
  const { map, show } = view;
  const now = new Date(missionNow()).toISOString().slice(11, 16).replace(':', '');
  const drawn = buildRadarAirspace(airspaceAreas(), airspaceRows(), { hats: flightHats(), show, now, worksAirports });
  const charted = chartOutlines(chartFeatures('AIRSPACE'), show);
  drawn.lines.features.unshift(...charted.lines); drawn.names.features.push(...charted.names);
  for (const part of ['fills', 'lines', 'names']) map.getSource(`radar-${part}`).setData(drawn[part]);
  map.getSource('radar-minimums').setData(minimumFeatures(show.minimums ? chartsOf('MINIMUM_ALTITUDES') : [], view.type, approachRadars(getActiveRadars(), view.facility)));
  // A Center map shows the airways its controller works; with none held yet, all of them.
  const own = drawn.own.features.map(f => f.geometry.coordinates[0]);
  map.getSource('radar-airways').setData(airwayLines(chartFeatures('AIRWAYS'), show.routes, view.type === 'CENTER' && own.length ? own : null));
  const fit = view.fitOwn && map.getContainer().clientWidth > 0 ? airspaceToFit(drawn.own.features, view.facility) : []; // no width: a panel behind another tab
  if (fit.length) { view.fitOwn = false; fitTo(view, fit); }
}

const radarViews = () => readyViews().filter(v => isRadarType(v.type));

/** Shows a new map the airspace its controller works, once: as soon as that is known, unless the controller has moved the map by then. */
export function fitOwnAirspace(view) {
  view.fitOwn = true;
  view.map.on('movestart', (e) => { if (e.originalEvent) view.fitOwn = false; }); // a resize or a new zoom limit moves the map too: not the controller
  drawAirspace(view);
}

/** After a switch, and when the map opens. */
export function drawRadarMap(view) { paintRadarMap(view); drawAirspace(view); }

function redraw() { radarViews().forEach(drawAirspace); }
onCharts(redraw);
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
