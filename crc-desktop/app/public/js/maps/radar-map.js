'use strict';

// Keeps the airspace of every map, and the airways and the minimum altitudes of the Center and Approach maps, as the server says they are: at each airspace frame, when the
// charts come, at a change of my Positions, at a switch, and once a minute because "hot within the hour" moves with the clock.

import { airspaceAreas, airspaceRows } from '../panels/airspace/airspace-store.js';
import { onEfspChanged } from '../panels/efsp/efsp-change-bus.js';
import { facilityOfPosition, facilityTopology } from '../panels/efsp/facility-topology.js';
import { flightHats } from '../panels/flight/flight-store.js';
import { shipPictures } from '../panels/ship/ship-store.js';
import { missionNow } from '../mission-clock.js';
import { getActiveRadars } from '../picture.js';
import { refreshAirspaceLayers } from '../airspace-layer.js';
import { missionHhmm, worksAirports } from './airspace-facts.js';
import { backgroundShow, minimumsTaken } from './approach-look.js';
import { approachRadars } from './approach-radars.js';
import { chartFeatures, chartsOf, onCharts } from './charts.js';
import { isRadarType } from './map-types.js';
import { airwayLines, chartOutlines } from './radar-charts.js';
import { buildRadarAirspace } from './radar-features.js';
import { minimumFeatures } from './radar-minimums.js';
import { paintRadarMap } from './radar-layers.js';
import { readyViews } from './views.js';

const MINUTE_MS = 60_000;

const FIT_PADDING_PX = 40;
/** Of my airspace, what a new map is opened on: on a Facility's own map that Facility's, whatever else I hold. */
export const airspaceToFit = (features, facility) => (facility ? features.filter(f => f.properties.owners.some(p => facilityOfPosition(p) === facility)) : features);
/** The corners round the airspace of the ships I am shown, `[[lon, lat]]`: it goes with a ship, so no area on the map is hers. */
export function shipAirspaceToFit(pictures, facility) {
  const theirs = facility ? facilityTopology().find(f => f.facilityId === facility)?.ships.map(s => s.ship) ?? [] : null;
  return pictures.filter(p => p.at && p.area && (!theirs || theirs.includes(p.id))).flatMap(({ at, area: { radiusNm } }) => {
    const north = radiusNm / 60, east = north / Math.cos(at.lat * Math.PI / 180);
    return [[at.lon - east, at.lat - north], [at.lon + east, at.lat + north]];
  });
}
function fitTo({ map }, points) {
  const lons = points.map(p => p[0]), lats = points.map(p => p[1]);
  map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { padding: FIT_PADDING_PX, animate: false });
}

function drawAirspace(view) {
  const { map } = view, show = backgroundShow(view), radarsOf = (facility) => approachRadars(getActiveRadars(), facility);
  const drawn = buildRadarAirspace(airspaceAreas(), airspaceRows(), { hats: flightHats(), show, now: missionHhmm(), worksAirports });
  const charted = chartOutlines(chartFeatures('AIRSPACE'), show);
  drawn.lines.features.unshift(...charted.lines); drawn.names.features.push(...charted.names);
  for (const part of ['fills', 'lines', 'names']) map.getSource(`radar-${part}`).setData(drawn[part]);
  const charts = chartsOf('MINIMUM_ALTITUDES'), minimums = view.show.minimums ? [minimumFeatures(charts, view.type, radarsOf(view.facility))] : [];
  const taken = minimumsTaken(view);
  if (taken.length) minimums.push(minimumFeatures(charts, 'APPROACH', taken.flatMap(radarsOf)));
  map.getSource('radar-minimums').setData({ type: 'FeatureCollection', features: minimums.flatMap(m => m.features) });
  // A Center map shows the airways its controller works; with none held yet, all of them.
  const own = drawn.own.features.map(f => f.geometry.coordinates[0]);
  map.getSource('radar-airways').setData(airwayLines(chartFeatures('AIRWAYS'), show.routes, view.type === 'CENTER' && own.length ? own : null));
  if (!view.fitOwn || map.getContainer().clientWidth === 0) return; // no width: a panel behind another tab
  const areas = airspaceToFit(drawn.own.features, view.facility).flatMap(f => f.geometry.coordinates[0]), fit = areas.length ? areas : shipAirspaceToFit(shipPictures(), view.facility);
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

function redraw() { radarViews().forEach(drawAirspace); refreshAirspaceLayers(); }
onCharts(redraw);
let lastMinute = 0;
onEfspChanged(['airspace', 'positions', 'snapshot'], redraw);
onEfspChanged('ship', () => radarViews().filter(v => v.fitOwn).forEach(drawAirspace)); // every second: only for a map still waiting to be fitted
// 'flights' carries my Positions as the flight wire knows them (flightHats), and is the beat the hour is looked at on.
let lastHats = '';
onEfspChanged('flights', () => {
  const hats = flightHats().join(), minute = Math.floor(missionNow() / MINUTE_MS);
  if (hats === lastHats && minute === lastMinute) return;
  lastHats = hats; lastMinute = minute;
  redraw();
});
