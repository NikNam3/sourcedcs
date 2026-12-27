'use strict';

// Round the picture of the ship's air radar: the bearing scale on its square edge, magnetic, what is set at the left, what is read at the right
// (the CATCC screen of USS John C. Stennis, 2007, Navy photo 070303-N-9928E-103).

import { html, NOTHING } from '../html.js';
import { fixed } from '../dial.js';
import { deg3, hhmm, wholeOf } from '../values.js';
import { box, bar, pair, words } from './controls.js';
import { bearingOf, milesOf } from './sea-plane.js';
import { tens } from './air-tracks.js';

export const SIZE = 640, INSET = 26;
const C = SIZE / 2, HALF = C - INSET, END = SIZE - INSET, LEFT = INSET + 8, RIGHT = END - 8, NAME_X = END - 104, LINE = 14;
const RAD = Math.PI / 180, xy = (p) => p.map(fixed).join(' ');

/** Where a bearing from the ship meets the edge, `out` pixels outside it. */
export function edgeAt([sx, sy], deg, out = 0) {
  const x = Math.sin(deg * RAD), y = -Math.cos(deg * RAD), u = x ? (C + Math.sign(x) * HALF - sx) / x : Infinity, v = y ? (C + Math.sign(y) * HALF - sy) / y : Infinity, k = Math.min(u, v);
  return [sx + x * k + (u <= v ? Math.sign(x) * out : 0), sy + y * k + (v < u ? Math.sign(y) * out : 0)];
}
export const bearingScale = (ship, toTrue) => html`${Array.from({ length: 72 }, (_, i) => {
  const deg = toTrue(i * 5), isTen = i % 2 === 0, [x, y] = edgeAt(ship, deg, 15);
  return html`<path class="tk" d="M${xy(edgeAt(ship, deg))}L${xy(edgeAt(ship, deg, isTen ? 5 : 3))}"/>${isTen ? words(x, y + 4, deg3(i * 5), 'bs', 'middle') : NOTHING}`;
})}`;

const lowOf = (diverts) => END - LINE * diverts.length - 54;
/** Where no label may stand. */
export const takenBy = (diverts) => [[INSET, INSET, 104, 76], [END - 112, INSET, 112, 126], [C - 128, END - 34, 256, 34], [END - 112, END - 56, 112, 56], [INSET, lowOf(diverts) - 22, 126, END - lowOf(diverts) + 22]];

const settings = (set, range) => html`${box('out', LEFT, INSET + 8, 20, '\u2212', 'Longer range')}${words(LEFT + 44, INSET + 23, range, 'big', 'middle')}${box('in', LEFT + 68, INSET + 8, 20, '+', 'Shorter range')}
  ${box('rings', LEFT, INSET + 32, 88, `RINGS ${set.rings || 'OFF'}`, 'Range rings, NM')}${box('offset', LEFT, INSET + 54, 88, set.isOffset ? 'OFFSET' : 'CENTER', 'Ship in the middle, or off it to see more of where you work', set.isOffset && set.middle.some(Boolean) ? '' : 'k')}
  ${bar('GAIN', LEFT, END - 33, set.gain, 'Gain')}${box('trail', LEFT, END - 25, 58, `TRL ${set.trail || 'OFF'}`, 'Trails, minutes')}${box('vector', LEFT + 64, END - 25, 58, `VEC ${set.vector || 'OFF'}`, 'Vectors, minutes')}`;

const divertLines = (diverts) => diverts.map((d, i) => { const y = lowOf(diverts) + 12 + i * LINE; return html`${words(LEFT, y, d.id, 'bl')}${words(LEFT + 40, y, deg3(d.bearingDeg), 'bl')}${words(LEFT + 92, y, d.nm, 'bl', 'end')}`; });

function shipLine({ now, facts, numbers, picture }) {
  const { at, weather } = picture, inHg = weather?.altimeterInHg;
  const [first, second] = [[`TIME ${hhmm(now)}`, `C:${facts.flyingCase.state.slice(-1)}`, inHg ? `ALT ${inHg.toFixed(2)}` : ''], [...(numbers.finalDeg === null ? [] : [`FB ${deg3(numbers.finalDeg)}`, `BRC ${deg3(numbers.brcDeg)}`]), `HDG ${deg3(at.magneticDeg)}`, `SPD ${wholeOf(at.kt)}`]];
  return html`${words(C, END - 21, first.filter(Boolean).join('  '), 'bl', 'middle')}${words(C, END - 7, second.join('  '), 'bl', 'middle')}`;
}

/** @param {{ side, c, seen }|null} one the picked aircraft @param {{ side, seen }|null} tanker the one it is to refuel from */
function readings(one, tanker, { set, geo, toMagnetic }) {
  const at = (y, name, value) => pair(NAME_X, RIGHT, INSET + y, name, value, 'bl'), cursor = set.cursor && geo.wayAt(set.cursor), from = one && tanker && { dx: one.seen.dx - tanker.seen.dx, dy: one.seen.dy - tanker.seen.dy };
  const way = (p) => deg3(toMagnetic(bearingOf(p)));
  return html`${one ? html`${words(NAME_X, INSET + 18, one.side, 'hi')}${at(33, 'BRG', way(one.seen))}${at(47, 'RNG', fixed(milesOf(one.seen)))}${at(61, 'ALT', one.altitude)}${at(75, 'GS', one.c.kt === null ? '' : tens(one.c.kt))}` : NOTHING}
    ${from ? html`${words(NAME_X, INSET + 89, `FROM ${tanker.side}`, 'k')}${at(103, 'BRG', way(from))}${at(117, 'RNG', fixed(milesOf(from)))}` : NOTHING}
    ${set.mark ? html`${pair(NAME_X, RIGHT, END - 40, 'EBL', deg3(toMagnetic(set.mark.deg)), 'bl')}${pair(NAME_X, RIGHT, END - 26, 'VRM', fixed(set.mark.nm), 'bl')}` : NOTHING}
    ${cursor ? pair(NAME_X, RIGHT, END - 10, 'CURSOR', `${way(cursor)}/${Math.round(milesOf(cursor))}`, 'bl') : NOTHING}`;
}

/** @param {object} o `mayDivert`: this Position names the divert fields */
export function frameLines(look, { set, geo, toTrue, toMagnetic, one, tanker, mayDivert }) {
  const heading = look.picture.at.headingDeg;
  return html`${bearingScale(geo.ship, toTrue)}<path class="hd" transform="translate(${xy(edgeAt(geo.ship, heading))}) rotate(${fixed(heading)})" d="M0 0L-5 10H5Z"/>
    <g class="rd">${settings(set, geo.range)}${mayDivert ? box('divert', LEFT, lowOf(look.picture.diverts) - 20, 58, 'DIVERT', 'Divert fields') : NOTHING}${divertLines(look.picture.diverts)}${shipLine(look)}${readings(one, tanker, { set, geo, toMagnetic })}</g>`;
}
