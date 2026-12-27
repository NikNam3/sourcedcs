'use strict';

// FORMATION, for the screen commander: which formation, each escort's station, ships moved one by one, the plane guard, own formations under a
// name. Stations are set first, on the board or by value, and go out together with ACCEPT. Approved mockup.

import { createShipPanel } from '../ship-panel.js';
import { askValue } from '../ask-value.js';
import { FORMATION_FRAME, formationSlots } from './formation-view.js';
import { SIZE, placeAt } from './board.js';
import { axisOf, draftAt, formationsOf, guardOf, readBearing, readName, readRange, rowsOf, wordsOf } from './formation-model.js';

const MOVES_AT = 5; // pixels

/** A press on the board picks a ship; dragging it, or its station, sets a new one. */
function listen(svg, ui) {
  let held = null;
  svg.addEventListener('pointerdown', (e) => {
    const id = e.target.closest('[data-k]')?.dataset.k ?? null;
    if (e.button !== 0) return;
    e.preventDefault();
    ui.picked = id;
    if (id) { svg.setPointerCapture(e.pointerId); held = { id, x: e.clientX, y: e.clientY, isMoving: false }; }
    ui.render();
  });
  svg.addEventListener('pointermove', (e) => {
    if (!held || !ui.mayMove || axisOf(ui.look) === null) return;
    held.isMoving ||= Math.hypot(e.clientX - held.x, e.clientY - held.y) > MOVES_AT;
    if (!held.isMoving) return;
    const r = svg.getBoundingClientRect(), { bearingDeg, nm } = placeAt((e.clientX - r.left) * SIZE / r.width, (e.clientY - r.top) * SIZE / r.height);
    ui.drafts = { ...ui.drafts, [held.id]: draftAt(ui.look, bearingDeg, nm) };
    ui.render();
  });
  for (const type of ['pointerup', 'pointercancel']) svg.addEventListener(type, () => { held = null; });
}

async function accept({ ui, order, redraw }) {
  const sent = ui.drafts;
  const ack = await order(wordsOf(sent));
  if (ack?.ok) ui.drafts = Object.fromEntries(Object.entries(ui.drafts).filter(([id, station]) => sent[id] !== station)); // one moved meanwhile stays
  redraw();
}

function setValue({ look, ui, a, button, redraw }) {
  const { station } = rowsOf(look, ui.drafts).find(r => r.id === ui.picked);
  const set = (bearingDeg, nm) => { ui.drafts = { ...ui.drafts, [ui.picked]: draftAt(look, bearingDeg, nm) }; redraw(); };
  if (a === 'b?') askValue(button, { label: 'Bearing', read: readBearing, pick: (deg) => set(deg, station.nm) });
  else askValue(button, { label: 'NM', read: readRange, pick: (nm) => set(station.bearingDeg, nm) });
}

function act(press) {
  const { look, ui, a, v, button, order, redraw } = press;
  const { saved, name } = formationsOf(look);
  const form = (n) => { ui.drafts = {}; order(`FORM ${n}`); redraw(); };
  if (a === 'pick') { ui.picked = v; redraw(); }
  if (a === 'form') form(v);
  if (a === 'saved') askValue(button, { choices: saved.map(n => ({ text: n, value: n, on: n === name })), pick: form });
  if (a === 'save') askValue(button, { label: 'Name', read: readName, pick: (n) => order(`SAVE ${n}`) });
  if (a === 'drop') order(`X SAVE ${name}`);
  if (a === 'cancel') { ui.drafts = {}; redraw(); }
  if (a === 'accept') accept(press);
  if ((a === 'b?' || a === 'r?') && axisOf(look) !== null) setValue(press);
  if (a === 'guard' && (v === 'ON') !== (guardOf(look) === ui.picked)) order(v === 'ON' ? `GUARD ${ui.picked}` : 'X GUARD');
}

export const formationPanels = createShipPanel('formation', {
  width: 880, height: 652, css: 'ship-bridge', frame: FORMATION_FRAME,
  start: ({ render }) => ({ picked: null, drafts: {}, render }),
  draw({ look, ui, put, slotOf, may }) {
    const ids = (look.steering?.escorts ?? []).map(e => e.id);
    ui.look = look;
    ui.mayMove = may('STN').hat !== null;
    ui.drafts = Object.fromEntries(Object.entries(ui.drafts).filter(([id]) => ids.includes(id)));
    if (ui.svg !== slotOf('board')) { ui.svg = slotOf('board'); listen(ui.svg, ui); }
    for (const [slot, markup] of Object.entries(formationSlots({ look, drafts: ui.drafts, picked: ids.includes(ui.picked) ? ui.picked : null, may }))) put(slot, markup);
  },
  act,
});
