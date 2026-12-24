'use strict';

// The strip panel's one popup (STATE-MODEL-PLAN-S3 Task 10). Esc wherever the focus is and a press outside cancel it, the
// press acting on nothing under it; its owner closes it on a commit. It closes by itself when what it is about is gone
// (`stays`), and redraws its content when the flights, the valid words or the stereo routes change. Nothing is sent by closing it. An answer
// that comes late closes only the popup it was sent from (`closePopup(handle)`), never one opened since.

import { ORDER, onEfspChanged } from '../efsp/efsp-change-bus.js';
import { everyDocument, onWindowClosing, windowOf } from '../../windows.js';
import { element } from './element.js';

const GAP = 2;
const EDGE = 6;

let _open = null; // { box, backdrop, onClose, stays, redraw }

/** @param {object} [which] the handle openPopup gave: close only while that popup is still the open one */
export function closePopup(which) {
  if (!_open || (which !== undefined && which !== _open)) return;
  const { box, backdrop, onClose } = _open;
  _open = null;
  box.remove();
  backdrop.remove();
  if (onClose) onClose();
}

/** Under the anchor, above it when there is no room below, never outside the window. */
function place(box, anchor) {
  const { innerWidth, innerHeight } = windowOf(anchor);
  const at = anchor.getBoundingClientRect();
  const own = box.getBoundingClientRect();
  const below = at.bottom + own.height + EDGE <= innerHeight;
  box.style.left = `${Math.max(EDGE, Math.min(at.left, innerWidth - own.width - EDGE))}px`;
  box.style.top = `${Math.max(EDGE, below ? at.bottom + GAP : at.top - own.height - GAP)}px`;
}

/**
 * @param {HTMLElement} anchor
 * @param {HTMLElement[]} content
 * @param {{ onClose?: () => void, stays?: () => boolean, redraw?: () => void }} how
 * @returns {object} this popup's handle, for closePopup
 */
export function openPopup(anchor, content, { onClose = null, stays = () => true, redraw = null } = {}) {
  closePopup();
  const backdrop = element('div', 'strips-backdrop');
  const box = element('div', 'strips-popup');
  backdrop.addEventListener('mousedown', (e) => { e.preventDefault(); closePopup(); });
  box.append(...content);
  const win = windowOf(anchor); // the panel's own, which may be a popped-out one
  win.document.body.append(backdrop, box);
  if (win !== window) win.focus(); // the click that opened it may have given the keyboard to the strips' window
  _open = { box, backdrop, onClose, stays, redraw };
  place(box, anchor);
  return _open;
}

onWindowClosing((win) => { if (_open && windowOf(_open.box) === win) closePopup(); });

everyDocument.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !_open) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  closePopup();
}, true);

onEfspChanged(['flights', 'stripWords', 'snapshot', 'stereoRoutes'], () => {
  if (!_open) return;
  if (!_open.stays()) closePopup(); else if (_open.redraw) _open.redraw();
}, { order: ORDER.VIEW });
