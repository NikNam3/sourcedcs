'use strict';

// A Center or Approach map zoomed in on an airfield whose Ground map cannot be seen shows what that map would (docs/adr/0210): the same
// layers, targets and labels, by the same code. `view.look` is then the Ground map it stands for (views.js lookOf): the view with a Ground map's
// type, airfield and switches, everything else its own.

import { markEfspChanged } from '../panels/efsp/efsp-change-bus.js';
import { groundOf } from '../panels/efsp/facility-topology.js';
import { flightHats } from '../panels/flight/flight-store.js';
import { drawGroundMap, openGroundMap } from './ground-map.js';
import { onMapSettings, sharedShow } from './map-settings.js';
import { isGroundType, isRadarType, MAP_TYPES } from './map-types.js';
import { drawRadarMap } from './radar-map.js';
import { sameMap } from './saved-maps.js';
import { homeMaps, placeOf } from './top-down.js';
import { readyViews, visibleViews } from './views.js';

const FROM_ZOOM = 13; // the airfield fills the map; further out its aircraft are one heap
const SIZES = [['center-targets', 'icon-size'], ['atc-labels', 'icon-text-fit-padding']]; // openGroundMap sets them

const showOf = () => ({ ...MAP_TYPES.GROUND.defaults, ...sharedShow('GROUND') });

/** The airfield in sight whose ground this map has taken over, or null. */
function fieldIn(view) {
  if (!isRadarType(view.type) || !view.visible || view.map.getZoom() < FROM_ZOOM) return null;
  const visible = visibleViews(), bounds = view.map.getBounds();
  const taken = flightHats().filter(p => placeOf(p, view, visible) === 'TAKEN').flatMap(homeMaps).filter(m => !visible.some(v => sameMap(v, m)));
  return taken.find(({ type, field }) => { const at = isGroundType(type) && groundOf(field)?.at; return at && bounds.contains([at.lon, at.lat]); })?.field ?? null;
}

function enter(view, field) {
  const { map } = view, look = Object.assign(Object.create(view), { type: 'GROUND', field, facility: null, show: showOf() });
  const before = { shown: map.getStyle().layers.map(({ id }) => [id, map.getLayoutProperty(id, 'visibility')]), sizes: SIZES.map(([id, key]) => map.getLayoutProperty(id, key)) };
  openGroundMap(look);
  drawGroundMap(look);
  Object.assign(view, { look, before });
}

function leave(view) {
  const { map, before: { shown, sizes } } = view;
  Object.assign(view, { look: null, before: null });
  for (const { id } of map.getStyle().layers) map.setLayoutProperty(id, 'visibility', 'none');
  for (const [id, visibility] of shown) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', visibility ?? 'visible');
  SIZES.forEach(([id, key], i) => map.setLayoutProperty(id, key, sizes[i]));
  drawRadarMap(view);
}

/** Before each drawing. */
export function updateGroundLook(view) {
  const field = fieldIn(view);
  if (field === (view.look?.field ?? null)) return;
  if (view.look) leave(view);
  if (field) enter(view, field);
  view.labelOffsets.clear(); // a label stands elsewhere there
}

/** Draws a radar map's background as what it shows now. */
export function drawRadarOrGround(view) { if (view.look) drawGroundMap(view.look); else drawRadarMap(view); }

onMapSettings((type) => { if (isGroundType(type)) for (const { look } of readyViews()) if (look) { look.show = showOf(); drawGroundMap(look); markEfspChanged('map'); } });
