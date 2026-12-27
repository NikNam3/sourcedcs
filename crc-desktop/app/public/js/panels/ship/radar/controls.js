'use strict';

// The boxes, bars and gestures both kinds of ship's radar have.
//   words(x, y, text, cls?, anchor?) · box(a, x, y, w, text, tip, cls?)  pressed as `a` · bar(name, x, y, value, tip)  pulled, 0 to 100 · pair(x, right, y, name, value, cls?)
//   nextOf(list, value)
//   attachGestures(svg, size, { zoom(step), hover(point|null), press(point), pull(name, value) })     points in the picture's units; `press` again while the button is held

import { html } from '../html.js';
import { fixed } from '../dial.js';

const BAR_PX = 62, NOTCH = 60;

export const words = (x, y, text, cls = '', anchor = 'start') => html`<text class="${cls}" x="${fixed(x)}" y="${fixed(y)}" text-anchor="${anchor}">${text}</text>`;
export const box = (a, x, y, w, text, tip, cls = '') => html`<g class="bt" data-a="${a}"><title>${tip}</title><rect x="${x}" y="${y}" width="${w}" height="18"/>${w > 24 ? words(x + 4, y + 13, text, cls) : words(x + w / 2, y + 13, text, cls, 'middle')}</g>`;
export const bar = (name, x, y, value, tip) => html`${words(x, y, name, 'k')}<g class="bt" data-bar="${name.toLowerCase()}" data-from="${x + 46}"><title>${tip}</title><rect x="${x + 44}" y="${y - 10}" width="${BAR_PX + 4}" height="12"/><path class="lv" d="M${x + 46} ${y - 4}h${fixed(value / 100 * BAR_PX)}"/></g>`;
export const pair = (x, right, y, name, value, cls = '') => html`${words(x, y, name, 'k')}${words(right, y, value, cls, 'end')}`;
export const nextOf = (list, value) => list[(list.indexOf(value) + 1) % list.length];

export function attachGestures(svg, size, { zoom, hover, press, pull }) {
  let wheel = 0, held = null; // held: { bar, from } or {} for the picture
  const pointOf = (e) => { const b = svg.getBoundingClientRect(); return [(e.clientX - b.left) / b.width * size, (e.clientY - b.top) / b.height * size]; };
  const move = (p) => { if (held?.bar) pull(held.bar, Math.max(0, Math.min(100, Math.round((p[0] - held.from) / BAR_PX * 100)))); else if (held) press(p); };
  svg.addEventListener('wheel', (e) => {
    e.preventDefault();
    wheel += e.deltaY;
    if (Math.abs(wheel) < NOTCH) return;
    zoom(Math.sign(wheel));
    wheel = 0;
  }, { passive: false });
  svg.addEventListener('pointerdown', (e) => {
    const onBar = e.target.closest('[data-bar]')?.dataset;
    if (e.button !== 0 || (!onBar && e.target.closest('[data-a]'))) return;
    held = onBar ? { bar: onBar.bar, from: Number(onBar.from) } : {};
    svg.setPointerCapture(e.pointerId);
    move(pointOf(e));
  });
  svg.addEventListener('pointermove', (e) => { const p = pointOf(e); hover(p); if (held) move(p); });
  for (const type of ['pointerup', 'pointercancel']) svg.addEventListener(type, () => { held = null; });
  svg.addEventListener('pointerleave', () => hover(null));
}
