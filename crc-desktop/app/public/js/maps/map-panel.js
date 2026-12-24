'use strict';

// A map as a dock panel: its element, its MapLibre map (made at the first layout, when the element has a size) and its end when the
// panel is closed. The place it shows is kept in the panel's parameters, which the dock layout saves.

import { openMapView } from '../map-setup.js';
import { groundPlace } from './ground-map.js';
import { onMapSettings, sharedShow } from './map-settings.js';
import { cleanShow } from './map-types.js';
import { cleanMap, cleanPlace } from './saved-maps.js';

let lastPlace = null; // where a new map opens: the place a map was last moved to

/** The empty scope says why it is empty; shown on every map while no radar is held (topbar.js updateNoAwacsUI, overlays.css). */
function noCoverageNote() {
  const note = document.createElement('div'); note.className = 'no-coverage';
  const text = document.createElement('div'); text.className = 'no-coverage-text';
  text.textContent = 'NO RADAR COVERAGE — HOLD A RADAR POSITION';
  note.append(text);
  return note;
}

/**
 * The dockview content renderer of one map panel. Its parameters, saved with the layout: `type`, `field` (a Ground map's airfield), `facility` (an Approach map's), `copy` (its number, from the second of the same map on), `place` and `show` (what its switches
 * say; map-types.js). A layout from before there were types has none, and is the tactical map it was.
 */
export function createMapPanel(id) {
  const element = document.createElement('div');
  element.className = 'map-panel';
  const container = document.createElement('div');
  container.className = 'map-container';
  const buttons = document.createElement('div');
  buttons.className = 'map-buttons';
  container.append(noCoverageNote(), buttons);
  element.append(container);
  let view = null, api = null, place = null, type = null, field = null, facility = null, show = null, fresh = false;
  const follows = [];
  const save = () => api.updateParameters({ type, show });

  const stopSettings = onMapSettings((changed) => { if (changed === type) { Object.assign(show, sharedShow(type)); view?.refresh(); } });

  return {
    element,
    init(panel) {
      api = panel.api;
      ({ type, field = null, facility = null } = cleanMap(panel.params));
      show = { ...panel.params?.show, ...cleanShow(type, panel.params?.show), ...sharedShow(type) };
      const saved = cleanPlace(panel.params?.place);
      fresh = !saved;
      place = saved ?? (field ? groundPlace(field) : null) ?? lastPlace;
      // Into a window of its own, or back: dockview says so before the element stands there.
      const moved = () => queueMicrotask(() => { view?.setVisible(api.isVisible); view?.resize(); });
      for (const event of [api.onDidLocationChange, api.onDidVisibilityChange]) if (event) follows.push(event(moved));
    },
    /** The Facility of a map saved without one is found when the Positions are known (dock-maps.js). */
    update({ params }) {
      const now = cleanMap(params).facility ?? null;
      if (now === facility) return;
      facility = now;
      view?.setFacility(now);
    },
    // MapLibre measures its container when it is made, and init() may come before dockview has attached the element.
    layout(width, height) {
      if (view) { view.resize(); return; }
      if (!(width > 0 && height > 0)) return;
      view = openMapView({ id, container, buttons, type, field, facility, show, place, fresh, save, onPlace(now) { lastPlace = now; api.updateParameters({ place: now }); } });
      view.setVisible(api.isVisible !== false);
    },
    dispose() { follows.forEach(f => f.dispose()); stopSettings(); view?.close(); view = null; },
  };
}
