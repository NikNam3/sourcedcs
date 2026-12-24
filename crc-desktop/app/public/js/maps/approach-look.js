'use strict';

// What a Center map shows of an Approach map it has taken over (docs/adr/0210): the airspace, minimum altitudes, points and final that map
// would, from as far out as that map itself could go (zoom-limits.js). Further out they are one heap. The runway box is a warning and shows at every zoom.

import { flightHats } from '../panels/flight/flight-store.js';
import { getActiveRadars } from '../picture.js';
import { approachRadars } from './approach-radars.js';
import { onMapSettings, sharedShow } from './map-settings.js';
import { isRadarType, SWITCHES } from './map-types.js';
import { takenOver } from './top-down.js';
import { readyViews, visibleViews } from './views.js';
import { approachLimits } from './zoom-limits.js';

const OF_THE_PICTURE = SWITCHES.filter(s => ['AIRSPACE', 'NAVIGATION'].includes(s.group) && s.key !== 'minimums').map(s => s.key); // the minimums are each Facility's own (radar-map.js)
const isOff = (v) => !v || v === 'Off';

/** A map's switches with those of a map it stands in for: what either has on. Its own value counts where both do. Pure. */
export const withTaken = (show, taken) => ({ ...show, ...Object.fromEntries(OF_THE_PICTURE.filter(k => isOff(show[k]) && !isOff(taken[k])).map(k => [k, taken[k]])) });

/** The switches a radar map's background is drawn with. */
export const backgroundShow = (view) => (view.approaches.length ? withTaken(view.show, sharedShow('APPROACH')) : view.show);

/** The Facilities whose minimum altitudes a map draws beside its own. */
export const minimumsTaken = (view) => (sharedShow('APPROACH').minimums ? view.approaches : []);

/** Has the map taken over an Approach map whose runway box is on? */
export const takesRunwayBox = (view) => view.overApproach && sharedShow('APPROACH').runway;

/** Is the map zoomed in on that Facility's radars as its own Approach map would be? */
function inSight({ map }, facility) {
  const radars = approachRadars(getActiveRadars(), facility), { clientWidth: width, clientHeight: height } = map.getContainer(), bounds = map.getBounds();
  return radars.some(r => bounds.contains([r.lon, r.lat])) && map.getZoom() >= approachLimits(radars, { width, height }).minZoom;
}

/** Before each drawing. @returns {boolean} the background is another now */
export function updateApproachLook(view) {
  if (!isRadarType(view.type)) return false;
  const taken = view.visible ? takenOver(view, visibleViews(), flightHats()).filter(m => m.type === 'APPROACH').map(m => m.facility) : [];
  view.overApproach = taken.length > 0;
  const now = taken.filter(f => inSight(view, f));
  if (now.join() === view.approaches.join()) return false;
  view.approaches = now;
  return true;
}

onMapSettings((type) => { if (type === 'APPROACH') for (const view of readyViews()) if (view.approaches.length) view.refresh(); });
