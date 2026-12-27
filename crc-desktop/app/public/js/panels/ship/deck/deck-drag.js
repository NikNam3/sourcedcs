'use strict';

// A cold jet is taken with the pointer and let go where it is to be towed; the wheel turns it while it is held, Escape lets it go. Nothing moves on
// deck before the server took it.
//   createDeckDrag({ pick(key), hold(drag|null), drop(jet, at), jetOf(key), place(at, from) }) -> { wire(svg) }
//     hold   where the held one is shown now: { jet, at } · place   a place near `at`, with its own heading, or `at`

import { metresAt } from './deck-picture.js';

const BEGINS_PX = 5, TURN_DEG = 15;

export function createDeckDrag({ pick, hold, drop, jetOf, place }) {
  let held = null; // { jet, x, y, h, at: null until it is moved }
  let wired = null;

  const show = () => hold(held?.at ? { jet: held.jet, at: held.at } : null);
  function end(isDrop) {
    const was = held;
    held = null;
    hold(null);
    if (isDrop && was?.at) drop(was.jet, was.at);
  }

  function wire(svg) {
    if (wired === svg) return;
    wired = svg;
    svg.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const key = e.target.closest('[data-jet]')?.dataset.jet || null, jet = key && jetOf(key);
      if (jet?.isCold && jet.state === 'STANDING') { held = { jet, x: e.clientX, y: e.clientY, h: jet.at.h, at: null }; svg.setPointerCapture(e.pointerId); }
      pick(key);
    });
    svg.addEventListener('pointermove', (e) => {
      if (!held || (!held.at && Math.hypot(e.clientX - held.x, e.clientY - held.y) < BEGINS_PX)) return;
      held.at = place({ ...metresAt(svg, e), h: held.h }, held.jet.at);
      show();
    });
    svg.addEventListener('pointerup', () => { if (held) end(true); });
    svg.addEventListener('pointercancel', () => { if (held) end(false); });
    svg.addEventListener('wheel', (e) => {
      if (!held) return;
      e.preventDefault();
      held.h += Math.sign(e.deltaY) * TURN_DEG;
      if (held.at) { held.at = { ...held.at, h: held.h }; show(); }
    }, { passive: false });
    svg.ownerDocument.addEventListener('keydown', (e) => { if (e.key === 'Escape' && held && svg.isConnected) end(false); });
  }
  return { wire };
}
