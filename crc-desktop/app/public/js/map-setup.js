'use strict';
import { buildAirports, buildBullseye, buildDrawings, buildNavpoints, buildTextMarks } from './geojson.js';
import { initIcons } from './icons.js';
import { addOverlayLayers } from './map-layers-overlays.js';
import { addTrackLayers } from './map-layers-tracks.js';
import { addGestureLayers } from './map-layers-gestures.js';
import { wireMapInteractions } from './map-interactions.js';
import { initElevationContours } from './elevation.js';
import { applyMapTheme } from './map-style.js';
import { mountAirspaceMenuButton, refreshAirspaceLayers } from './airspace-layer.js';
import { refreshPublishedPoints } from './published-points-layer.js';
import { mountScopeLists } from './scope-lists/index.js';
import { addRunwayAlertLayer } from './alerts-layer.js';
import { addAtpaLayer } from './atpa-layer.js';
import { maptilerKey, onMaptilerKey, transformMaptilerRequest } from './maptiler-key.js';
import { createBasemapFallback } from './basemap-fallback.js';
import { markEfspChanged } from './panels/efsp/efsp-change-bus.js';
import { addView, createView, removeView, setSourceData, useView } from './maps/views.js';
import { wireBorderTooltip } from './maps/border-tooltip.js';
import { serveCenterSymbols } from './maps/center-symbols.js';
import { drawGroundMap, openGroundMap } from './maps/ground-map.js';
import { isGroundType, isRadarType, isTacticalType, listsOf } from './maps/map-types.js';
import { drawRadarOrGround } from './maps/ground-look.js';
import { fitOwnAirspace } from './maps/radar-map.js';
import { updateZoomLimits } from './maps/zoom-limits.js';
import { applyScale, updateMap } from './geojson.js';
import { missionData } from './picture.js';
import { DRAG_PX } from './maps/label-machine.js';
import { windowOf } from './windows.js';
import { followWindow } from './maps/map-windows.js';

// ── Map initialisation ────────────────────────────────────────────────────
// Sets up all MapLibre sources, layers, and event handlers.

// The key arrives after the map exists (it is fetched at login). The basemap source is then pointed at MapTiler again
// (basemap-fallback.js), in place: the style is never replaced (setStyle would destroy the GeoJSON layers below), and the
// reload drops the tiles that errored without the key. Glyphs are local (app/glyph-route.js), so no GeoJSON tile ever
// errors for want of the key (live test T3's retry of every source's errored tiles is gone with that).

// The basemap note (U-GLYPHS 1b). No key, a refused or exhausted one, or MapTiler down: the basemap source switches to
// the keyless fallback (basemap-fallback.js) and a quiet grey note says so; with the fallback down too the map stays usable
// on the style's Background layer (the scope, strips and every panel do not depend on tiles). Dark cockpit: grey, no colour.
const NOTICE_TEXT = { fallback: 'FALLBACK BASEMAP', none: 'NO BASEMAP' };
function createBasemapNotice(container) {
  const note = document.createElement('div');
  note.className = 'basemap-notice'; note.hidden = true;
  container.appendChild(note);
  return (state) => { note.textContent = NOTICE_TEXT[state] ?? ''; note.hidden = !NOTICE_TEXT[state]; };
}

const basemaps = new Map(); // view -> its fallback: each map asks for its own tiles
/** 'maptiler', 'fallback' or 'none', of the first map (for the specs and the log). */
export function basemapState() { return [...basemaps.values()][0]?.state ?? 'maptiler'; }
onMaptilerKey(() => { for (const b of basemaps.values()) b.onKey(); });

const DEFAULT_PLACE = { center: [35.4258, 37.0021], zoom: 7 };

/** What the mission holds, on every map: at the mission's arrival and when a map opens. */
export function drawMission() {
  if (!missionData) return;
  setSourceData('airports', buildAirports());
  setSourceData('bullseye', buildBullseye());
  setSourceData('navpoints', buildNavpoints());
  setSourceData('drawings', buildDrawings());
  setSourceData('text-marks', buildTextMarks());
}

/**
 * Opens a map in a container that has its size. Each map panel has one (maps/map-panel.js).
 * @param {{ id: string, container: HTMLElement, buttons: HTMLElement, type: string, field: string|null, facility: string|null, show: object, fresh: boolean, place: {center, zoom}|null, onPlace: (place) => void,
 *   save: () => void }} o `onPlace`: the controller moved the map; `fresh`: it has no
 *   place of its own yet, so a radar map shows the controller's airspace; `save` keeps `show`, which is changed in place
 * @returns {{ resize: () => void, refresh: () => void, setVisible: (visible: boolean) => void, setFacility: (facility: string|null) => void, close: () => void }} `refresh`: a switch changed
 */
export function openMapView({ id, container, buttons, type, field = null, facility = null, show, place, fresh = false, onPlace, save }) {
  const map = new maplibregl.Map({
    container,
    style: '/crc-desktop-scope-style.json',
    // The style carries no key: MapTiler requests get it here once crc-sync has handed it over (maptiler-key.js).
    // Glyphs come from the local server (app/server.js /fonts/), never MapTiler: a failed glyph range hides every track.
    transformRequest: (url) => (url.startsWith('/fonts/') ? { url: location.origin + url } : transformMaptilerRequest(url)),
    ...(place ?? DEFAULT_PLACE),
    // A press that moves less than this is a click, more is a label drag (maps/label-machine.js). MapLibre's default (3 px)
    // dropped the click of a press that moved 3-7 px, which was then too short to drag the label either.
    clickTolerance: DRAG_PX,
  });
  const view = createView({ id, container, buttons, map, type, field, facility, show, save });
  const radar = isRadarType(type);
  const draw = radar ? drawRadarOrGround : isGroundType(type) ? drawGroundMap : null; // the tactical map follows the theme
  addView(view);
  const undo = [];
  const follow = followWindow(map);
  if (windowOf(container) !== window) follow(); // it opened as a tab of a popped-out window

  const notice = createBasemapNotice(container);
  const basemap = createBasemapFallback({
    getMap: () => map,
    getKey: maptilerKey,
    onChange: (state) => {
      if (state === 'fallback') console.warn('[map] MapTiler unavailable: fallback basemap until crc-sync supplies a working key');
      if (state === 'none') console.warn('[map] fallback basemap unavailable too: no basemap');
      notice(state);
    },
  });
  basemaps.set(view, basemap);
  map.on('error', (e) => { basemap.onMapError(e); });
  // maplibre fires 'load' from a render frame, and a map whose only tiles errored draws nothing more, so the frame
  // that would announce it never comes: nudge it until the map is ready (view.ready gates every overlay).
  const nudge = setInterval(() => { if (view.ready) clearInterval(nudge); else map.triggerRepaint(); }, 400);

  map.dragRotate.disable();
  map.touchZoomRotate.disableRotation();

  map.on('load', () => {
    initIcons(map);
    serveCenterSymbols(map);

    addOverlayLayers(map);
    addRunwayAlertLayer(map);
    addAtpaLayer(map);
    addTrackLayers(map);
    addGestureLayers(map);
    if (isGroundType(type)) openGroundMap(view);
    wireMapInteractions(view);

    view.ready = true;
    view.refresh = () => { if (view.ready && draw) { draw(view); updateMap(); } };
    if (radar) useView(view); // the top bar shows the map just opened
    applyScale();
    applyMapTheme();
    initElevationContours(map);
    drawMission();
    refreshPublishedPoints();
    if (radar) wireBorderTooltip(view);
    if (radar && fresh) fitOwnAirspace(view);
    if (isTacticalType(type)) undo.push(mountAirspaceMenuButton(view));
    if (listsOf(type).length > 0) undo.push(mountScopeLists(view));
    refreshAirspaceLayers();
    if (draw) view.refresh();
    updateZoomLimits(view);
    // How far out a map goes depends on the panel's size, and one opened behind another tab has none until it is shown.
    map.on('resize', () => { updateZoomLimits(view); if (view.fitOwn) view.refresh(); });
    markEfspChanged('alerts', 'map'); // a map opened later has the alerts of now
    map.on('zoomend', updateMap); // zoomed in on an airfield it may show its ground (maps/ground-look.js)
    map.on('moveend', () => { const { lng, lat } = map.getCenter(); onPlace({ center: [lng, lat], zoom: map.getZoom() }); });
  });

  return {
    resize: follow,
    refresh: () => view.refresh(),
    /** Another map takes over what this one shows while it cannot be seen (maps/top-down.js). */
    setVisible(now) { if (view.visible === now) return; view.visible = now; markEfspChanged('map'); },
    setFacility(now) { view.facility = now; if (view.ready) updateZoomLimits(view); },
    close() {
      clearInterval(nudge);
      removeView(view);
      markEfspChanged('scope', 'map'); // the top bar's cells follow the map now in use, and another map takes over what this one showed
      basemaps.delete(view);
      for (const f of undo) f();
      map.remove();
    },
  };
}
