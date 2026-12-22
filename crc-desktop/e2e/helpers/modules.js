'use strict';

/* The specs' one way into the client's modules (BRIDGE; it replaced the old classic-globals shim).
 *
 * `installAppModules(page)` puts `window.crc` on the page: one namespace object per module the specs use,
 * made with a dynamic `import()` of the same URL main.js loaded, so each is the very module record the app
 * runs (live bindings: `crc.flights` is the store the panel renders). Nothing in production reads or
 * writes `window.crc`, and there are no getters on `window`.
 *
 *   crc.state.getEfspPosition(id)
 *   crc.ws.setEfspSender('sendEfspFrequencyMutation', fn)   // a sender is replaced through the owning module's setter,
 *   crc.sync.setSendToSync(fn)                      // never by assigning to a name
 *
 * Inside page.evaluate / waitForFunction, read `crc.<key>.<name>`. Add a module to MODULES when a spec needs it.
 */

const MODULES = {
  state: '/js/panels/efsp/efsp-state.js',
  ws: '/js/panels/efsp/efsp-ws.js',
  sync: '/js/sync.js',
  dock: '/js/dock-handle.js', // crc.dock.dock is the dockview instance (null until initDock runs); toggleDockPanel etc. delegate to dock.js
  app: '/js/app.js', // crc.app._ws, applySnapshot, applyCoverage
  mapHandle: '/js/map-handle.js', // crc.mapHandle.map, .mapReady
  terrainGrid: '/js/terrain-grid.js', // crc.terrainGrid.terrainGrid(), .terrainGridState() (crc-sync docs/adr/0133)
  elevation: '/js/elevation.js', // crc.elevation.updateElevationContours
  settings: '/js/settings.js', // crc.settings.settings
  settingsRegistry: '/js/settings-registry.js', // crc.settingsRegistry.registerSettingsTab
  picture: '/js/picture.js', // crc.picture.history, .labelOffsets, .latestFromServer
  geojson: '/js/geojson.js',
  geo: '/js/geo.js',
  atc: '/js/atc-scope.js',
  airspaces: '/js/panels/airspace/airspace-store.js', // crc.airspaces.applyAirspaces, airspaceRows
  airspaceLayer: '/js/airspace-layer.js',
  msgRegistry: '/js/panels/efsp/efsp-message-registry.js',
  changeBus: '/js/panels/efsp/efsp-change-bus.js', // crc.changeBus.markEfspChanged
  maptilerKey: '/js/maptiler-key.js', // crc.maptilerKey.loadMaptilerKey (LT-UI T3)
  mapSetup: '/js/map-setup.js', // crc.mapSetup.basemapState (U-GLYPHS basemap fallback)
  trackPanel: '/js/panels/track-panel.js', // crc.trackPanel.showTrackPanel
  magnetic: '/js/magnetic.js', // crc.magnetic.applyTheaterFacts
  flights: '/js/panels/flight/flight-store.js', // crc.flights.flightRecords
  flightWs: '/js/panels/flight/flight-ws.js', // crc.flightWs.sendCreate, sendEnd
  stripActions: '/js/panels/flight/strip-actions.js', // crc.stripActions.sendTyped
  selection: '/js/panels/flight/selection.js', // crc.selection.selectedStrip
  topology: '/js/panels/efsp/facility-topology.js', // crc.topology.facilityIds
  alerts: '/js/panels/efsp/alerts-state.js', // crc.alerts.getAllEfspConflicts, alertsOfKind
};

/** Runs after page.goto('/'). Resolves once every module is imported and `window.crc` exists. */
async function installAppModules(page) {
  await page.evaluate(async (modules) => {
    if (window.crc) return;
    const crc = {};
    for (const [key, url] of Object.entries(modules)) crc[key] = await import(url);
    window.crc = crc;
  }, MODULES);
}

module.exports = { MODULES, installAppModules };
