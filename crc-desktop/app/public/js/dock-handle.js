'use strict';

// What the panels need from the dock without importing it (DESK-SPLIT; dock.js imports every panel's init, so a panel that
// imported dock.js made a cycle): the panel titles, the dockview instance, and the dock's actions, which dock.js registers
// at load. A leaf: it imports nothing.

// Single source of truth for every panel's user-facing name. Every spot
// that displays a panel's name — its dockview tab title, its row label in
// the radars-panel's Panels section (panels/radar-panel.js's panelControlRows()), the
// topbar RADARS/PANELS button's own text — reads from here, so renaming a
// panel means changing exactly one string instead of hunting through both
// files and the static HTML and hoping none of the copies drift apart (this
// exact drift is what prompted consolidating it: the topbar button's label
// used to be hardcoded in index.html separately from the panel's own title
// here in dock.js). The maps have no entry: they
// are numbered (maps/saved-maps.js mapTitle).
export const PANEL_TITLES = {
  track:    'TRACK INFO',
  radars:   'PANELS',
  settings: 'SETTINGS',
  strips:   'STRIPS',
  airport:  'AIRPORT',
  radio2:   'RADIO',          // the radio (ADR 0158); id `radio2` kept for saved layouts, `radio` was the Python bridge's (ADR 0173)
  airspace: 'AIRSPACE',
  frequencies: 'FREQUENCIES',
  altitude: 'ALTITUDE',
  par:      'PAR',            // the PAR scope (crc-sync docs/adr/0190); not a Position id: the panel's title
  helm:     'HELM',           // a ship's panels (panels/ship/, crc-sync docs/adr/0226)
  airplan:  'AIR PLAN',
  formation: 'FORMATION',
  prifly:   'PRIFLY',
  flightdeck: 'FLIGHT DECK',
  statusboard: 'STATUS BOARD',
  racetrack: 'RACETRACK',
  marshal:  'MARSHAL',
  departure: 'DEPARTURE',
  final:    'FINAL',
  bridgeradar: 'BRIDGE RADAR',
  marshalmap: 'MAP MARSHAL',
  approachmap: 'MAP APPROACH',
  departuremap: 'MAP DEPARTURE',
};

/** The panel is open in the main window: another can be placed beside it. One in a window of its own (dock-popouts.js) is not. */
export const inMainWindow = (panel) => !!panel && panel.api.location.type !== 'popout';

/** The place beside a panel of the grid, on its longer side. */
export const besidePanel = ({ id, api }) => ({ referencePanel: id, direction: api.group.api.height > api.group.api.width ? 'below' : 'right' });

export let dock = null;
export function setDock(d) { dock = d; }

let _actions = null;
export function registerDockActions(actions) { _actions = actions; }
function act(name) {
  if (!_actions) throw new Error(`dock action ${name} called before dock.js loaded`);
  return _actions[name];
}

export function ensureTrackPanel(...args) { return act('ensureTrackPanel')(...args); }
export function isDockPanelOpen(...args) { return act('isDockPanelOpen')(...args); }
export function toggleDockPanel(...args) { return act('toggleDockPanel')(...args); }
export function openMaps(...args) { return act('openMaps')(...args); }
export function addMap(...args) { return act('addMap')(...args); }
/** For a panel that may be open several times (dock-copies.js): whether another can be opened; null for the others. */
export function hasRoomForCopy(...args) { return act('hasRoomForCopy')(...args); }
export function addPanelCopy(...args) { return act('addPanelCopy')(...args); }
export function mapRows(...args) { return act('mapRows')(...args); }
export function showMap(...args) { return act('showMap')(...args); }
export function closeMap(...args) { return act('closeMap')(...args); }
