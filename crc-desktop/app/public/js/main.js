// The CRC client entry point (ESM-1, H87: native ES modules, no bundler). index.html loads the CDN scripts
// (maplibregl, dockview) and the local server's /js/config.js as classic scripts first, then this one module.
//
// Every module is imported once, in the order index.html listed the classic scripts. ESM evaluates in dependency
// order, not in this order, so nothing here relies on it: the start-up calls that used to run at script-execution
// time are made below, after every module has been evaluated (docs/wip/ESM-1.md, step 4).
import './sync.js';
import './geo.js';
import './magnetic.js';
import './iff.js';
import './track-label.js';
import './atc-scope.js';
import './geojson.js';
import './icons.js';
import './map-setup.js';
import './elevation.js';
import './los.js';
import './dock.js';
import './panels/topbar.js';
import './panels/settings/index.js';
import './panels/radar-panel.js';
import './panels/los-panel.js';
import './panels/airport-selector.js';
import './panels/track-panel.js';
import './panels/altitude-panel.js';
import './panels/airport/index.js';
import './panels/efsp/efsp-state.js';
import './panels/efsp/efsp-ws.js';
import './panels/efsp/frequency-panel.js';
import './panels/flight/flight-messages.js';
import './panels/par/par-messages.js';
import './panels/ship/ship-messages.js';
import './panels/airspace/airspace-messages.js';
import './panels/airspace/airspace-ws.js';
import './app.js';
import { atcTick } from './atc-scope.js';
import { startApp } from './app.js';

// atc-scope.js started its beat when it loaded (before app.js booted).
setInterval(atcTick, 500);
// app.js's boot sequence (it ran last among the "provider" scripts).
startApp();
