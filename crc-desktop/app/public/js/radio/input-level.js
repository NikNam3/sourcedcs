'use strict';

// The microphone's level as a bar, live while it can be seen: a hidden tab, a closed panel or a fold hears nothing. Leaf but for the DOM helper.

import { el } from './radio-dom.js';

const QUIETEST_DB = -60;
const FALL = 0.9; // of the last level per 20 ms block, so a word leaves a mark the eye can follow

/** @param {number} peak 0 to 1 @returns {number} per cent of the bar */
export function levelPercent(peak) {
  if (!(peak > 0)) return 0;
  return Math.round(Math.max(0, Math.min(1, 1 - 20 * Math.log10(peak) / QUIETEST_DB)) * 100);
}

/** @param {(fn: (peak: number) => void) => () => void} listen the engine's onInputLevel */
export function buildInputLevel(listen) {
  const bar = el('i');
  const element = el('span', 'radio-level', null, { role: 'img', 'aria-label': 'Input level' });
  element.appendChild(bar);
  let stop = null, level = 0;
  const show = (peak) => { level = Math.max(peak, level * FALL); bar.style.width = `${levelPercent(level)}%`; };
  function setSeen(seen) {
    if (seen === !!stop) return;
    if (seen) { stop = listen(show); return; }
    stop(); stop = null; level = 0; bar.style.width = '0';
  }
  const watch = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((entries) => setSeen(entries.at(-1).isIntersecting));
  watch?.observe(element);
  return { element, dispose() { watch?.disconnect(); setSeen(false); } };
}
