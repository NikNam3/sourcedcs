'use strict';

// AIR PLAN, for air operations: when the deck launches and recovers, and the recovery tankers (CV NATOPS 3.1.1). The hours are a strip; a window
// is picked with a press, moved by dragging it, made longer or shorter at its right edge, in steps of five minutes. Approved mockup.

import { createShipPanel } from '../ship-panel.js';
import { askValue } from '../ask-value.js';
import { wantsConfirm } from '../ship-orders.js';
import { isRunning } from '../ship-reads.js';
import { hhmm } from '../values.js';
import { PLAN_FRAME, planSlots } from './airplan-view.js';
import { CHART_MINUTES, dragged, leastMinutes, movedTo, nextEvent, readMinutes, readTime, shownWindow, startOf } from './airplan-model.js';

const SURE_MS = 4000;
const MINUTE_MS = 60_000;
const WAIT_MS = 10_000; // no route by then: what the server has is shown again
const MOVES_AT = 4; // pixels
const LATER = [-10, -5, 5, 10, 20];
const LENGTHS = [10, 15, 20, 25, 30, 40];

async function takeOut(w, { ui, order, redraw }) {
  const isSure = ui.sure?.id === w.id;
  clearTimeout(ui.sure?.timer);
  ui.sure = null;
  const ack = await order(`${isRunning(w) ? 'CLOSE' : 'X WIN'} ${w.id}${isSure ? ' CFM' : ''}`);
  if (wantsConfirm(ack)) {
    ui.sure = { id: w.id, text: (ack.refusal.detail ?? 'WAITING').toUpperCase(), timer: setTimeout(() => { ui.sure = null; redraw(); }, SURE_MS) };
  }
  redraw();
}

/** Another start or length, shown at once: where the ship cannot make it the window goes to the first one she can, and the panel says so for a moment. */
async function moveTo(look, w, { at = null, minutes = w.minutes }, { ui, order, redraw }) {
  const start = startOf(look, w), asked = { id: w.id, at: at ?? start, minutes, was: w.startAt, isLength: at === null, isSeen: false, isTaken: false };
  ui.asked = asked;
  setTimeout(() => { if (ui.asked === asked) { ui.asked = null; redraw(); } }, WAIT_MS);
  redraw();
  if (!(await order(`CHG ${w.id} ${at === null ? `${minutes}M` : hhmm(at)}`))?.ok && ui.asked === asked) ui.asked = null;
  else asked.isTaken = true;
  redraw();
}

async function addEvent({ look, order }) {
  for (const text of nextEvent(look)) if (!(await order(text))?.ok) return;
}

function act(press) {
  const { look, ui, a, v, button, order, redraw } = press;
  const w = shownWindow(look, ui.picked);
  if (a === 'pick') { ui.picked = v; redraw(); return; }
  if (a === 'add') { addEvent(press); return; }
  if (a === 'now') { order(`WIN ${v}`); return; }
  if (!w) return;
  if (a === 'x') takeOut(w, press);
  if (a === 'tk') order(`CHG ${w.id} T${v}`);
  if (a === 'at') {
    const start = startOf(look, w);
    askValue(button, { label: 'Start', read: (t) => readTime(t, look.now), pick: (at) => { ui.picked = w.id; if (at !== start) moveTo(look, w, { at }, press); },
      choices: LATER.map(m => ({ text: `${m > 0 ? '+' : ''}${m}`, value: start + m * MINUTE_MS, off: start + m * MINUTE_MS < look.now })) });
  }
  if (a === 'len') {
    const least = leastMinutes(look, w);
    askValue(button, { label: 'Minutes', read: (t) => { const m = readMinutes(t); return m !== null && m >= least ? m : null; }, pick: (m) => { ui.picked = w.id; if (m !== w.minutes) moveTo(look, w, { minutes: m }, press); },
      choices: LENGTHS.map(m => ({ text: m, value: m, off: m < least, on: m === w.minutes })) });
  }
}

/** The strip's own pointer: a press picks, a drag moves or stretches. */
function listen(svg, press) {
  const { ui, now, order, redraw } = press;
  let from = null; // the pointer's x where the drag began
  const drop = () => { from = null; ui.drag = null; redraw(); };
  svg.addEventListener('pointerdown', (e) => {
    const id = e.target.closest('[data-k]')?.dataset.k, look = now(), w = look.windows.find(x => x.id === id);
    if (!w || e.button !== 0) return;
    e.preventDefault();
    svg.setPointerCapture(e.pointerId);
    from = e.clientX;
    ui.held = { id, isEdge: Boolean(e.target.dataset.edge), at: startOf(look, w), minutes: w.minutes, least: leastMinutes(look, w), by: 0, isFixed: isRunning(w) };
  });
  svg.addEventListener('pointermove', (e) => {
    if (from === null) return;
    const { held } = ui, isMoving = Math.abs(e.clientX - from) > MOVES_AT && (held.isEdge || !held.isFixed) && ui.mayChange;
    held.by = (e.clientX - from) / svg.getBoundingClientRect().width * CHART_MINUTES;
    if (isMoving || ui.drag) { ui.drag = held; redraw(); }
  });
  svg.addEventListener('pointerup', () => {
    if (from === null) return;
    const { held, drag } = ui, to = drag && dragged(drag);
    ui.picked = held.id === ui.picked && !drag ? null : held.id;
    drop();
    const look = now(), w = look.windows.find(x => x.id === held.id);
    if (!w || !to) return;
    if (to.minutes !== held.minutes) moveTo(look, w, { minutes: to.minutes }, press);
    else if (to.at !== held.at) moveTo(look, w, { at: to.at }, press);
  });
  svg.addEventListener('pointercancel', drop);
  svg.ownerDocument.addEventListener('keydown', (e) => { if (e.key === 'Escape' && ui.drag) drop(); }, { signal: ui.off.signal });
}

export const airPlanPanels = createShipPanel('airplan', {
  width: 880, height: 256, css: 'ship-bridge', frame: PLAN_FRAME,
  start: ({ render, order, say }) => ({ picked: null, drag: null, held: null, sure: null, asked: null, render, order, say, off: new AbortController(), stop() { this.off.abort(); } }),
  draw({ look, ui, put, slotOf, may }) {
    ui.look = look;
    ui.mayChange = may('CHG').hat !== null;
    if (ui.drag && !look.windows.some(w => w.id === ui.drag.id)) ui.drag = null;
    const moved = ui.asked?.isTaken ? movedTo(look, ui.asked) : null;
    if (moved !== null) ui.asked = null;
    if (moved) queueMicrotask(() => ui.say?.(`EARLIEST ${hhmm(moved)}`));
    const svg = slotOf('chart');
    if (ui.svg !== svg) { ui.svg = svg; listen(svg, { ui, now: () => ui.look, order: ui.order, redraw: ui.render }); }
    const shown = shownWindow(look, ui.picked);
    const slots = planSlots({ look, shown, picks: { picked: shown?.id ?? null, drag: ui.drag, asked: ui.asked }, may, asking: ui.sure && ui.sure.id === shown?.id ? ui.sure.text : null });
    for (const [slot, markup] of Object.entries(slots)) put(slot, markup);
  },
  act,
});
