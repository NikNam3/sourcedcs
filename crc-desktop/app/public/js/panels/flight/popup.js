'use strict';

// The strip panel's one popup (STATE-MODEL-PLAN-S3 Task 10). Esc wherever the focus is and a press outside cancel it, the
// press acting on nothing under it; its owner closes it on a commit. It closes by itself when what it is about is gone
// (`stays`), and redraws its content when the flights or the valid words change. Nothing is sent by closing it.

import { ORDER, onEfspChanged } from '../efsp/efsp-change-bus.js';
import { element } from './element.js';

const GAP = 2;
const EDGE = 6;

let _open = null; // { box, backdrop, onClose, stays, redraw }

export function closePopup() {
  if (!_open) return;
  const { box, backdrop, onClose } = _open;
  _open = null;
  box.remove();
  backdrop.remove();
  if (onClose) onClose();
}

/** Under the anchor, above it when there is no room below, never outside the window. */
function place(box, anchor) {
  const at = anchor.getBoundingClientRect();
  const own = box.getBoundingClientRect();
  const below = at.bottom + own.height + EDGE <= window.innerHeight;
  box.style.left = `${Math.max(EDGE, Math.min(at.left, window.innerWidth - own.width - EDGE))}px`;
  box.style.top = `${Math.max(EDGE, below ? at.bottom + GAP : at.top - own.height - GAP)}px`;
}

/**
 * @param {HTMLElement} anchor
 * @param {HTMLElement[]} content
 * @param {{ onClose?: () => void, stays?: () => boolean, redraw?: () => void }} how
 */
export function openPopup(anchor, content, { onClose = null, stays = () => true, redraw = null } = {}) {
  closePopup();
  const backdrop = element('div', 'strips-backdrop');
  const box = element('div', 'strips-popup');
  backdrop.addEventListener('mousedown', (e) => { e.preventDefault(); closePopup(); });
  box.append(...content);
  document.body.append(backdrop, box);
  _open = { box, backdrop, onClose, stays, redraw };
  place(box, anchor);
}

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !_open) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  closePopup();
}, true);

onEfspChanged(['flights', 'stripWords', 'snapshot'], () => {
  if (!_open) return;
  if (!_open.stays()) closePopup(); else if (_open.redraw) _open.redraw();
}, { order: ORDER.VIEW });
