'use strict';

// Which value of an opened Center label the pointer is on, so a click on it edits that value. MapLibre does not say which letter was hit:
// the label is centred on its anchor with its lines left-justified, so the place of each piece follows from the widths of its glyphs. Pure.

import { CHAR_EM, LINE_EM } from '../label-box.js';

const GLYPH_EM = 24; // MapLibre's glyph metrics are at 24 px

/** @returns {(char: string) => number} a glyph's width in ems as this map draws it; the estimate until the glyphs have loaded */
export function glyphWidths(map, stack) {
  const glyphs = map.style?.glyphManager?.entries?.[stack]?.glyphs ?? {};
  return (char) => { const w = glyphs[char.codePointAt(0)]?.metrics?.advance; return Number.isFinite(w) ? w / GLYPH_EM : CHAR_EM; };
}

/**
 * @param {{ lines: { text: string, field?: string }[][], x: number, y: number, sizePx: number }} label its centre and text size on the screen
 * @param {{ x: number, y: number }} point @param {(char: string) => number} widthOf in ems
 * @returns {{ field: string, left: number, right: number, top: number, bottom: number }|null} null beside a value that has a field
 */
export function fieldAt({ lines, x, y, sizePx }, point, widthOf) {
  const width = (text) => Array.from(text).reduce((sum, c) => sum + widthOf(c), 0) * sizePx;
  const lineH = LINE_EM * sizePx;
  const left = x - Math.max(...lines.map(l => width(l.map(s => s.text).join('')))) / 2;
  const top = y - (lines.length * lineH) / 2;
  const row = Math.floor((point.y - top) / lineH);
  let at = left;
  for (const { text, field } of lines[row] ?? []) {
    const right = at + width(text);
    if (field && point.x >= at && point.x <= right) return { field, left: at, right, top: top + row * lineH, bottom: top + (row + 1) * lineH };
    at = right;
  }
  return null;
}
