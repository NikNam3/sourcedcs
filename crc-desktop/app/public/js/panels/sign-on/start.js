'use strict';

// When the sign-on map stands over the panels: with no Position signed on (after the login, after signing off all of
// them), and when the controller opens it with the POSITIONS button. A lost connection never opens it: the Positions are
// declared again by themselves (efsp-ws.js). It is made at its first opening.

import { lastUsedView } from '../../maps/views.js';
import { onEfspChanged } from '../efsp/efsp-change-bus.js';
import { hasTopology } from '../efsp/facility-topology.js';
import { element } from '../flight/element.js';
import { asksToMe } from './asks-state.js';
import { drawAsks } from './ask.js';
import { createColumn } from './column.js';
import { createSignOnMap } from './map.js';
import { boundsOf } from './map-layers.js';
import { clearPicks, focused, followAsks, followStaffing, pendingChanges, pick, pickLast, pickLine, pickOnly, picked, places, resetPicks, setFocus, signedOnNow, submitPicks, watch } from './picks.js';
import { namesOf } from './view.js';

let host = null;    // the dock's root: signing on needs no map panel
let parts = null;   // { root, chart, column }
let byHand = false; // opened with the button
let shown = false;

const isSignedOn = () => Object.keys(signedOnNow()).length > 0;
export const isSignOnOpen = () => shown;
/** The map under the specs' hands (e2e/sign-on.spec.js). */
export const signOnMap = () => parts?.chart.map ?? null;

function choose(place, positions) {
  setFocus(place);
  parts.column.clearFind();
  if (place.kind === 'AIRSPACE') pick(place.facilityId, positions); else draw();
}

/** Sends the picks; the scope comes back over the airspace taken. */
function submit() {
  const taken = submitPicks();
  if (!isSignedOn()) return;
  byHand = false;
  const bounds = taken.length ? boundsOf(places().filter(p => p.positions.some(id => taken.includes(id)))) : null;
  refresh();
  if (bounds) lastUsedView()?.map.fitBounds(bounds, { padding: 40, maxZoom: 9, animate: false });
}

function make() {
  const root = element('div', '');
  root.id = 'sign-on';
  const mapBox = element('div', 'sign-on-map');
  const side = element('div', 'sign-on-side');
  root.append(mapBox, side);
  host.append(root);
  const column = createColumn(side, { pick, watch, pickOnly, clear: clearPicks, submit, close: closeSignOn });
  parts = { root, column, chart: createSignOnMap(mapBox, choose) };
  new ResizeObserver(() => parts.chart.resize()).observe(mapBox);
}

function draw() {
  if (!shown) return;
  const all = places();
  parts.chart.draw(all, picked(), focused());
  parts.column.draw({ places: all, focus: focused(), picked: picked(), signedOn: isSignedOn(), pending: pendingChanges(), line: pickLine() });
  drawAsks(parts.column.askRoot, all);
}

/** The top bar's button: what is held, and whether somebody asks while the map is closed. */
function drawButton() {
  const button = document.getElementById('btn-positions');
  if (!button) return;
  const names = namesOf(places(), Object.values(signedOnNow()).flat());
  button.querySelector('span').textContent = names;
  button.title = names;
  button.classList.toggle('asked', !shown && asksToMe().length > 0);
}

function refresh() {
  const open = hasTopology() && (byHand || !isSignedOn());
  if (open !== shown) {
    shown = open;
    if (open && !parts) make();
    if (open) (byHand || isSignedOn() ? resetPicks : pickLast)();
    parts?.root.classList.toggle('open', open);
    if (open) parts.chart.resize();
  }
  draw();
  drawButton();
}

export function openSignOn() { byHand = true; refresh(); }
/** Back to the scope without a change; with no Position there is no scope to go back to. */
export function closeSignOn() { byHand = false; refresh(); }

/** @param {HTMLElement} dockRoot */
export function initSignOn(dockRoot) {
  host = dockRoot;
  document.getElementById('btn-positions')?.addEventListener('click', () => (shown && isSignedOn() ? closeSignOn() : openSignOn()));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && shown && isSignedOn()) closeSignOn(); });
  onEfspChanged(['snapshot', 'positions'], () => { if (shown) followStaffing(); refresh(); });
  onEfspChanged(['asks'], () => { followAsks(); refresh(); });
  onEfspChanged(['airspace', 'mission'], refresh);
  onEfspChanged(['signOn'], () => { draw(); drawButton(); });
  refresh();
}
