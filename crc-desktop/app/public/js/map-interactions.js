'use strict';
import { keepLabelDistance, updateMap } from './geojson.js';
import { hideBullseyeCursor, updateBullseyeCursor, updateMeasureLine } from './panels/topbar.js';
import { applyBullseyePick } from './panels/settings-panel.js';
import { closeAptWeatherPanel, showAptWeatherPanel } from './panels/airport-selector.js';
import { markEfspChanged } from './panels/efsp/efsp-change-bus.js';
import { closeTrackPanel } from './panels/track-panel.js';
import { wireLabelGestures } from './maps/label-gestures.js';
import { useView } from './maps/views.js';
import { clearSelection } from './panels/flight/selection.js';
import { bullseyePickTarget } from './view-state.js';
import { missionData } from './picture.js';

// The scope's pointer handling (DESK-SPLIT, split out of map-setup.js's initMap): airport clicks, the combined
// mouse-move (BRA, measure line) and the right-click measure line; a contact and its label are maps/label-gestures.js's. Run once per map,
// from its 'load'. A measure line belongs to its map (maps/views.js).

export function wireMapInteractions(view) {
  const { map } = view;
  map.getCanvas().addEventListener('mousedown', () => { useView(view); markEfspChanged('scope'); }); // the top bar shows this map's cells

  wireLabelGestures(view);

  let zoom = map.getZoom();
  map.on('zoom', () => { const now = map.getZoom(); keepLabelDistance(view, now - zoom); zoom = now; });

  // ── Left-click on airport label → weather panel ──────────────────────
  map.on('click', 'airport-labels', (e) => {
    if (bullseyePickTarget) return;
    e.preventDefault();
    const feat = e.features && e.features[0];
    if (!feat) return;
    const label  = feat.properties.label;
    const apt    = missionData && missionData.airports &&
      missionData.airports.find(a => (a.icao || a.name) === label);
    showAptWeatherPanel(label, apt ? apt.icao : null, e.originalEvent.clientX, e.originalEvent.clientY, map.getContainer());
  });

  // Refreshes the extended centerline's zoom-dependent tick spacing as soon
  // as a zoom gesture settles, rather than waiting for the next track tick.
  map.on('zoomend', () => updateMap());

  // Click on empty map → close track panel + weather panel, no strip selected
  // (or, in bullseye pick mode, set the target coalition's override position)
  map.on('click', (e) => {
    if (bullseyePickTarget) {
      applyBullseyePick(bullseyePickTarget, e.lngLat.lat, e.lngLat.lng);
      return;
    }
    if (!e.defaultPrevented) {
      closeTrackPanel();
      closeAptWeatherPanel();
      clearSelection();
    }
  });

  // ── Combined mousemove: BRA + measure line ───────────────
  map.getCanvas().addEventListener('mousemove', (e) => {
    updateBullseyeCursor(map, e);

    if (view.measure) {
      const rect  = map.getCanvas().getBoundingClientRect();
      const point = map.unproject([e.clientX - rect.left, e.clientY - rect.top]);
      updateMeasureLine(map, view.measure.startLng, view.measure.startLat, point.lng, point.lat);
    }
  });

  // Off the map, the readout is blank: leaving the canvas, including onto a panel over it (H163).
  map.getCanvas().addEventListener('mouseleave', () => hideBullseyeCursor());

  // ── Right-click measure line ─────────────────────────────────────────
  map.getCanvas().addEventListener('mousedown', (e) => {
    if (e.button !== 2) return;
    e.preventDefault();
    const rect   = map.getCanvas().getBoundingClientRect();
    const point  = map.unproject([e.clientX - rect.left, e.clientY - rect.top]);
    view.measure = { startLng: point.lng, startLat: point.lat };
    map.dragPan.disable();
  });

  map.getCanvas().addEventListener('contextmenu', (e) => e.preventDefault());

  map.getCanvas().addEventListener('mouseup', (e) => {
    if (e.button !== 2 || !view.measure) return;
    view.measure = null;
    map.dragPan.enable();
    map.getSource('measure').setData({ type: 'FeatureCollection', features: [] });
  });
}
