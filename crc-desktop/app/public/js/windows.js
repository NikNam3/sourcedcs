'use strict';

// The windows CRC draws in: the main one and the popped-out ones (dock-popouts.js). There is one set of modules, the main
// window's; a popped-out panel is only its elements, moved to another document. So what a panel hears from "the document"
// or looks up in it goes through here, and works wherever the panel is. A leaf: it imports nothing.

const popped = new Set();       // the popped-out Window objects
const heard = [];               // { on: 'document' | 'window', type, fn, options }, for the windows still to come
const placed = new Set();       // shared elements (the cursor readout) standing in a popped-out window
const whenClosed = new Set();
let bodyWatch = null;

const targetOf = (win, on) => (on === 'document' ? win.document : win);
const captures = (options) => (typeof options === 'object' && options !== null ? !!options.capture : !!options);

function listenOn(on) {
  const main = () => (on === 'document' ? document : window);
  return {
    addEventListener(type, fn, options) {
      heard.push({ on, type, fn, options });
      for (const target of [main(), ...[...popped].map(w => targetOf(w, on))]) target.addEventListener(type, fn, options);
    },
    removeEventListener(type, fn, options) {
      const i = heard.findIndex(h => h.on === on && h.type === type && h.fn === fn && captures(h.options) === captures(options));
      if (i >= 0) heard.splice(i, 1);
      for (const target of [main(), ...[...popped].map(w => targetOf(w, on))]) target.removeEventListener(type, fn, options);
    },
  };
}

const focusedPopout = () => [...popped].find(w => w.document.hasFocus());

/** `document` for a panel's code: its listeners are heard in every window, its lookups look in every window. */
export const everyDocument = Object.assign(listenOn('document'), {
  getElementById(id) {
    const here = document.getElementById(id);
    if (here || !popped.size) return here;
    for (const w of popped) { const there = w.document.getElementById(id); if (there) return there; }
    return null;
  },
  querySelectorAll: (selector) => [document, ...[...popped].map(w => w.document)].flatMap(d => [...d.querySelectorAll(selector)]),
});
Object.defineProperties(everyDocument, {
  /** The element with the keyboard, in the window that has it. */
  activeElement: { get: () => (focusedPopout()?.document ?? document).activeElement },
  /** No window can be seen. */
  hidden: { get: () => !!document.hidden && [...popped].every(w => w.document.hidden) },
});

/** `window` for a listener that must hear every window (`blur`). */
export const everyWindow = listenOn('window');

/** The window an element, or anything else that names its `ownerDocument`, stands in. */
export const windowOf = (node) => node?.ownerDocument?.defaultView ?? window;

/** The element has its own window's focus, whether or not that window is in front: what is typed in it is not redrawn. */
export const isActiveElement = (el) => (el.ownerDocument ?? document).activeElement === el;

/** A client rectangle that also says whose window it is in, to anchor a popup at. */
export const rectIn = (node, rect) => Object.assign(rect, { ownerDocument: node.ownerDocument });

/** Puts an element the whole client shares into the window `node` is in. It comes home when that window closes. */
export function placeInWindowOf(el, node) {
  const { document: doc } = windowOf(node);
  if (!el || !doc || el.ownerDocument === doc) return;
  doc.body.append(el);
  if (doc === document) placed.delete(el); else placed.add(el);
}

const overlap = (a, b) => a.screenX < b.screenX + b.outerWidth && b.screenX < a.screenX + a.outerWidth
  && a.screenY < b.screenY + b.outerHeight && b.screenY < a.screenY + a.outerHeight;

/**
 * Gives an element the keyboard, also when it is in another window than the one in use. A window that would come in front
 * of the one in use is left behind it: the element then has the keyboard once its window is clicked.
 */
export function focusAcross(el) {
  if (!el) return;
  if (popped.size && el.isConnected) {
    const to = windowOf(el), from = focusedPopout() ?? window;
    if (to !== from && !overlap(to, from)) to.focus();
  }
  el.focus();
}

const copyBodyClass = (win) => { win.document.body.className = document.body.className; }; // light, black-white, no-radar, data-stale, dcs-gone

/** A popped-out window has loaded, before anything is moved to it. */
export function windowOpened(win) {
  popped.add(win);
  for (const { on, type, fn, options } of heard) targetOf(win, on).addEventListener(type, fn, options);
  copyBodyClass(win);
  if (!bodyWatch) {
    bodyWatch = new MutationObserver(() => popped.forEach(copyBodyClass));
    bodyWatch.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  }
}

/** It is about to close, its document still there. */
export function windowClosing(win) {
  if (!popped.delete(win)) return;
  for (const { on, type, fn, options } of heard) targetOf(win, on).removeEventListener(type, fn, options);
  for (const el of placed) if (windowOf(el) === win) { document.body.append(el); placed.delete(el); }
  for (const fn of whenClosed) fn(win);
}

/** @param {(win: Window) => void} fn what stood open in that window goes */
export function onWindowClosing(fn) { whenClosed.add(fn); }
