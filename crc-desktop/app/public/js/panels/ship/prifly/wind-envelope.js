'use strict';

// The wind display over the Air Boss's seat, after the MORIAH repeater MFCR-15 (seen in Pri-Fly on George H.W. Bush): the wind as a dot on a
// polar grid, blue where jets may launch and land. SVG content as markup.

import { html, NOTHING } from '../html.js';
import { fixed, onDial, point } from '../dial.js';
import { DASH, deg3, wholeOf } from '../values.js';

const X = 200, Y = 262, KNOT = 3.6, TOP = 40;
const range = (from, to, step) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

const GRID = html`${range(5, TOP, 5).map(kt => html`<circle class="gr" cx="${X}" cy="${Y}" r="${fixed(kt * KNOT)}"/>`)}
  ${range(0, 350, 10).map((d) => {
    const p = point(X, Y, 162, d);
    return html`<path class="gr" d="M${onDial(X, Y, 5 * KNOT, d)}L${onDial(X, Y, TOP * KNOT, d)}"/>${d % 30 ? NOTHING : html`<text class="gn" x="${fixed(p.x)}" y="${fixed(p.y + 5)}" text-anchor="middle">${d}</text>`}`;
  })}${range(10, TOP, 10).map(kt => html`<text class="ye" x="${X}" y="${fixed(Y + kt * KNOT + (kt === TOP ? -4 : 4))}" text-anchor="middle">${kt}</text>`)}`;

/** At least `least` knots along the angled deck, at most `most` across it. */
function area(least, most, deckDeg) {
  const corner = (across, along) => onDial(X, Y, Math.hypot(across, along) * KNOT, Math.atan2(across, along) * 180 / Math.PI - deckDeg);
  const far = Math.sqrt(TOP * TOP - most * most), r = fixed(TOP * KNOT);
  return html`<path class="okw" d="M${corner(-most, least)}L${corner(-most, far)}A${r} ${r} 0 0 1 ${corner(most, far)}L${corner(most, least)}Z"/>`;
}

const box = ([name, value, tone = ''], i) => html`<rect class="bx" x="${8 + i * 77.5}" y="8" width="74" height="46"/>
  <text class="dv ${tone}" x="${45 + i * 77.5}" y="34" text-anchor="middle">${value}</text><text class="cp" x="${45 + i * 77.5}" y="49" text-anchor="middle">${name}</text>`;

/**
 * @param {{ over: object|null, isWrong: boolean, least: number, most: number|null, deckDeg: number, name: string, heading, brc, turn: string, isTurnNear: boolean }} w
 *   `over` the wind over the deck (ship picture), `isWrong` a window is open and it does not fit
 */
export function windDisplay({ over, isWrong, least, most, deckDeg, name, heading, brc, turn, isTurnNear }) {
  const tone = isWrong ? 'rd' : '', dot = over && point(X, Y, Math.min(over.kt, TOP + 2) * KNOT, over.fromDeg);
  return html`${[['WIND DIR', over ? deg3(over.fromDeg) : DASH, tone], ['WIND SPEED', wholeOf(over?.kt), tone], ['HEADING', deg3(heading)], ['BRC', deg3(brc)], ['TURN', turn, isTurnNear ? 'ye' : '']].map(box)}
    ${most === null ? NOTHING : area(least, most, deckDeg)}${GRID}${dot ? html`<circle class="wdot ${over.isRight ? 'gd' : 'rd'}" cx="${fixed(dot.x)}" cy="${fixed(dot.y)}" r="6"/>` : NOTHING}
    <text class="nm" x="${X}" y="452" text-anchor="middle">${name}</text>`;
}
