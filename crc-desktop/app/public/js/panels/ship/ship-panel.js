'use strict';

// One of a ship's panels (station-panels.js): its frame of named slots, drawn anew when the ship's picture or the flights change and once a
// second, each slot only when it says something new. What is pressed goes to `act`; a refusal is said at the foot of the panel. With two ships
// the panel asks which. A display fills its panel: it is as large as the tighter side allows, and what the other side has left goes to its
// picture (ship-fit) or its lines (css/ship-panels.css). It scrolls only where it would be too small to read.
//   createShipPanel(base, { width, height, frame, draw, act, start? })
//     width, height   what the display is laid out for, in pixels
//     frame   markup with `data-s="<slot>"`
//     draw({ look, ui, put, slotOf, isMine })     look: ship-reads.js shipNow · ui: this panel's own picks, an object `start(panel)` made
//              put(slot, markup) · slotOf(slot) the element · may(word, subjectId?) ship-orders.js mayType
//     act({ look, ui, a, v, button, order, say, sayAck, redraw, shift })     sayAck(ack): what was refused · order(text, subjectId?, hat?) sends; resolves to the ack or null
// Focus stays on the key that has it; the press is the pointer's going down, so that a redraw cannot lose it.

import { createStationPanels } from '../../station-panels.js';
import { onEfspChanged } from '../efsp/efsp-change-bus.js';
import { html, NOTHING, putMarkup } from './html.js';
import { keyButton } from './parts.js';
import { shipIds, shipNow } from './ship-reads.js';
import { mayType, refusalOf, sendOrder } from './ship-orders.js';

const TICK_MS = 1000;
const SAID_MS = 6000;
const ZOOM = { min: 0.35, max: 2 };

function openPanel(root, nameTab, { width, height, css, frame, draw, act, start = () => ({}) }) {
  const written = new Map(); // slot -> markup text
  let slots = new Map();
  let shown = null;          // the ship drawn last
  let picked = null;
  let said = null;           // { text, timer }
  let box = null;
  const ui = {};
  const resize = new ResizeObserver(() => fit());

  const slotOf = (name) => slots.get(name) ?? null;

  function put(name, markup) {
    const node = slotOf(name), { text } = markup;
    if (!node || written.get(name) === text) return;
    const focused = node.contains(node.ownerDocument.activeElement) ? node.ownerDocument.activeElement.dataset : null;
    const same = focused?.a === undefined ? null : `[data-a="${CSS.escape(focused.a)}"][data-v="${CSS.escape(focused.v ?? '')}"]`;
    written.set(name, text);
    putMarkup(node, markup);
    if (same) node.querySelector(same)?.focus();
  }

  function build() {
    putMarkup(root, frame);
    box = root.firstElementChild;
    slots = new Map([...root.querySelectorAll('[data-s]')].map(n => [n.dataset.s, n]));
    written.clear();
    fit();
  }

  function fit() {
    const { offsetWidth: wide, offsetHeight: high } = root; // not the client size: a scroll bar would change what decides about it
    if (!box || !wide || !high) return;
    const zoom = Math.max(ZOOM.min, Math.min(ZOOM.max, wide / width, high / height));
    box.style.width = `${Math.max(width, wide / zoom)}px`;
    box.style.height = `${Math.max(height, high / zoom)}px`;
    box.style.zoom = String(zoom);
  }

  function clear() {
    root.replaceChildren();
    slots = new Map();
    shown = box = null;
  }

  /** Two ships and none picked: the controller says which. */
  function ask(ids) {
    const question = html`<div class="ship-which">${ids.map(id => keyButton({ a: 'ship', v: id, text: id }))}</div>`;
    if (written.get('which') === question.text && shown === null && root.childElementCount) return;
    clear();
    putMarkup(root, question);
    written.set('which', question.text);
  }

  function say(text) {
    clearTimeout(said?.timer);
    said = text ? { text, timer: setTimeout(() => { said = null; render(); }, SAID_MS) } : null;
    render();
  }

  async function order(text, subjectId = shown, hat) {
    const ack = await sendOrder(subjectId, text, hat);
    if (ack) say(refusalOf(ack));
    return ack;
  }

  function render() {
    const ids = shipIds();
    const id = ids.includes(picked) ? picked : ids.length === 1 ? ids[0] : null;
    nameTab(ids.length > 1 ? id : null);
    if (id === null) { if (ids.length) ask(ids); else clear(); return; }
    if (id !== shown) { shown = id; Object.keys(ui).forEach(k => delete ui[k]); Object.assign(ui, start({ render, order, say })); build(); }
    const look = shipNow(id);
    draw({ look, ui, put, slotOf, may: (word, subjectId = id) => mayType(subjectId, word) });
    put('said', said ? html`<span>${said.text}</span>` : NOTHING);
  }

  function press(e) {
    const button = e.target.closest?.('[data-a]');
    if (!button || button.disabled || (e.type === 'pointerdown' && e.button !== 0)) return;
    e.preventDefault();
    const { a, v } = button.dataset;
    if (a === 'ship') { picked = v; written.clear(); render(); return; }
    act({ look: shipNow(shown), ui, a, v, button, order, say, sayAck: (ack) => say(refusalOf(ack)), redraw: render, shift: e.shiftKey });
  }

  root.classList.add('ship-panel', css);
  root.addEventListener('pointerdown', press);
  root.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset?.a !== undefined) press(e); });
  resize.observe(root);
  return { render, close() { resize.disconnect(); clearTimeout(said?.timer); ui.stop?.(); } };
}

export function createShipPanel(base, spec) {
  const panels = createStationPanels(base, { open: (root, nameTab) => openPanel(root, nameTab, spec), tickMs: TICK_MS });
  onEfspChanged(['ship', 'flights'], panels.renderAll);
  return panels;
}
