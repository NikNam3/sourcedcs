'use strict';

// The instruments of HELM, after the helm display on Nimitz and Bush: a white compass band under a fixed line, readings in boxes below it, her
// speed on a scale as on the Navy's throttles (NTSB MAR-19/01 fig. 6), and the wind over the deck on a ring around the ship. SVG content as markup.

import { html, NOTHING } from '../html.js';
import { onDial, band, fixed, point, turnOf } from '../dial.js';
import { deg3 } from '../values.js';

const range = (from, to, step) => Array.from({ length: Math.max(0, Math.floor((to - from) / step) + 1) }, (_, i) => from + i * step);

const C = { x: 160, y: 156, outer: 148, inner: 116, spread: 1.6, end: 80 };

/** Heading up, 50 degrees to each side; `ordered` the course she is steered to, or null. */
export function compass(heading, ordered) {
  const bandPath = html`<path class="band" d="${band(C.x, C.y, C.outer, C.inner, -C.end, C.end)}"/>`;
  const line = html`<path class="lub" d="M${C.x} ${C.y - C.outer - 6}V${C.y - C.inner}"/>`;
  if (heading === null) return html`${bandPath}${line}`;
  const ticks = range(Math.ceil((heading - 49) / 2) * 2, heading + 49, 2).map((d) => {
    const a = (d - heading) * C.spread, isTen = d % 10 === 0;
    const number = isTen && Math.abs(a) < C.end - 5
      ? html`<text class="dg" transform="translate(${onDial(C.x, C.y, C.outer - 24, a)}) rotate(${fixed(a)})" text-anchor="middle">${deg3(d)}</text>` : NOTHING;
    return html`<path class="tick" d="M${onDial(C.x, C.y, C.outer, a)}L${onDial(C.x, C.y, C.outer - (isTen ? 11 : 6), a)}"/>${number}`;
  });
  return html`${bandPath}${ticks}${ordered === null ? NOTHING : orderMark(turnOf(ordered - heading))}${line}`;
}

function orderMark(byDeg) {
  const a = Math.max(6 - C.end, Math.min(C.end - 6, byDeg * C.spread));
  return html`<path class="ord" d="M${onDial(C.x, C.y, C.inner - 1, a)}L${onDial(C.x, C.y, C.inner - 15, a - 5)}L${onDial(C.x, C.y, C.inner - 15, a + 5)}Z"/>`;
}

/** Three readings in boxes: name, value. */
export const boxes = (list) => list.map(([name, value], i) => html`<rect class="box" x="${47 + i * 77}" y="150" width="72" height="42"/>
  <text class="cap" x="${83 + i * 77}" y="164" text-anchor="middle">${name}</text><text class="val" x="${83 + i * 77}" y="185" text-anchor="middle">${value}</text>`);

const FASTEST = 30;
const HIGH = 236;
const yOf = (kt) => fixed(8 + (FASTEST - Math.max(0, Math.min(FASTEST, kt))) / FASTEST * HIGH);

export function speedScale(kt, ordered) {
  const lines = range(0, FASTEST, 1).map(v => html`<path class="sc" d="M38 ${yOf(v)}h${v % 5 ? 5 : 10}"/>${v % 5 ? NOTHING : html`<text class="cap" x="52" y="${Number(yOf(v)) + 4}">${v}</text>`}`);
  return html`<rect class="well" x="18" y="8" width="16" height="${HIGH}"/>${kt === null ? NOTHING : html`<rect class="bar" x="18" y="${yOf(kt)}" width="16" height="${fixed(Number(yOf(0)) - Number(yOf(kt)))}"/>`}
    ${lines}${ordered === null ? NOTHING : html`<path class="ord" d="M16 ${yOf(ordered)}l-13 -6v12z"/>`}`;
}

const R = { x: 88, y: 88, outer: 82, inner: 58 };

/**
 * The ship from above, the wind on her deck as an arrow; green where it may come from at its strength now.
 * @param {{ fromDeg: number, kt: number }|null} over @param {number|null} maxCrossKt @param {number} deckDeg how far her landing area points left
 */
export function windRing(over, maxCrossKt, deckDeg) {
  const { x, y, outer, inner } = R;
  const ticks = range(0, 350, 10).map((d) => {
    const p = point(x, y, inner + 8, d);
    return html`<path class="tick" d="M${onDial(x, y, outer, d)}L${onDial(x, y, outer - (d % 30 ? 5 : 8), d)}"/>${d % 30 ? NOTHING : html`<text class="dg sm" x="${fixed(p.x)}" y="${fixed(p.y + 3.5)}" text-anchor="middle">${d > 180 ? 360 - d : d}</text>`}`;
  });
  const half = over && maxCrossKt !== null ? Math.asin(Math.min(1, maxCrossKt / Math.max(over.kt, 0.1))) * 180 / Math.PI : null;
  return html`<circle class="ringb" cx="${x}" cy="${y}" r="${(outer + inner) / 2}" stroke-width="${outer - inner}"/>${ticks}
    ${half === null ? NOTHING : html`<path class="ok" d="${band(x, y, inner - 2, inner - 8, -deckDeg - half, half - deckDeg)}"/>`}
    <path class="hull" d="M${x} ${y - 34}L${x + 8} ${y - 20}V${y + 32}H${x - 8}V${y - 20}Z"/><path class="angle" d="M${x + 6} ${y + 30}L${x - 4} ${y - 26}"/>
    ${!over || over.kt < 1 ? NOTHING : html`<path class="needle" d="M${onDial(x, y, inner - 10, over.fromDeg)}L${onDial(x, y, 12, over.fromDeg)}"/>
      <path class="head" d="M${onDial(x, y, 8, over.fromDeg)}L${onDial(x, y, 22, over.fromDeg - 18)}L${onDial(x, y, 22, over.fromDeg + 18)}Z"/>`}`;
}
