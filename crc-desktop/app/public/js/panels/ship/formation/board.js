'use strict';

// The board of FORMATION: a maneuvering board, north up, the carrier in the middle, a ring for each mile and a line for each ten degrees (the
// Navy's paper form; Frantzen and Ehresman, Naval Postgraduate School, September 2001, hdl.handle.net/10945/1650, fig. 4 and 5). A ship is a
// circle with its middle marked and a line for its heading, as Navy displays draw a friendly one; a station is a cross, joined to its ship
// while that is on its way. SVG content as markup; `placeAt` turns a point of it back into a bearing and miles.

import { html, NOTHING } from '../html.js';
import { fixed, point, turnOf } from '../dial.js';
import { deg3 } from '../values.js';
import { axisOf } from './formation-model.js';

export const SIZE = 600;
const C = SIZE / 2, RINGS = 10, EDGE = 262, MILE = EDGE / RINGS;
const NAME_WIDE = 7.8;

const p = (deg, nm) => point(C, C, nm * MILE, deg);
const to = ({ x, y }) => `${fixed(x)} ${fixed(y)}`;
const bearings = (step) => Array.from({ length: 360 / step }, (_, i) => i * step);

const GRID = html`${Array.from({ length: RINGS }, (_, i) => html`<circle class="${i + 1 === RINGS ? 'rim' : (i + 1) % 5 ? 'rg' : 'rg five'}" cx="${C}" cy="${C}" r="${fixed((i + 1) * MILE)}"/>`)}
  ${bearings(10).map((d) => {
    const name = p(d, RINGS + 0.75);
    return html`<path class="${d % 30 ? 'rd' : 'rd main'}" d="M${to(p(d, d % 30 ? 1 : 0.4))}L${to(p(d, RINGS))}"/><text class="bg" x="${fixed(name.x)}" y="${fixed(name.y + 4)}" text-anchor="middle">${d === 0 ? '000' : deg3(d)}</text>`;
  })}<path class="rim" d="${bearings(1).filter(d => d % 10).map(d => `M${to(p(d, RINGS))}L${to(p(d, RINGS + (d % 5 ? 0.12 : 0.22)))}`).join('')}"/>`;

/** One path of jets: a line on each side of it. */
const lane = (deg, { fairwayNm, fairwayHalfNm }) => [-90, 90].map((side) => {
  const [from, end, by] = [{ x: C, y: C }, p(deg, fairwayNm), p(deg + side, fairwayHalfNm)];
  const dx = by.x - C, dy = by.y - C;
  return html`<path class="ln" d="M${fixed(from.x + dx)} ${fixed(from.y + dy)}L${fixed(end.x + dx)} ${fixed(end.y + dy)}"/>`;
});

const cross = ({ x, y }, n) => `M${fixed(x - n)} ${fixed(y)}h${2 * n}M${fixed(x)} ${fixed(y - n)}v${2 * n}`;

function shipMark(row, isPicked) {
  const at = row.at ? p(row.at.bearingDeg, row.at.nm) : null, station = row.station ? p(row.station.bearingDeg, row.station.nm) : null;
  if (!at || row.at.nm > RINGS + 0.5) return NOTHING;
  const isRight = at.x < SIZE - 90, wide = row.id.length * NAME_WIDE, bow = point(at.x, at.y, 20, row.at.headingDeg);
  const isJoined = row.isAway && station && !row.isMoved;
  return html`<g class="${['sh', isPicked && 'pk', row.isInWay && 'inway'].filter(Boolean).join(' ')}" data-k="${row.id}">
    ${isJoined ? html`<path class="way" d="M${to(at)}L${to(station)}"/><path class="st" d="${cross(station, 6)}"/>` : NOTHING}
    <circle class="sp" cx="${fixed(at.x)}" cy="${fixed(at.y)}" r="7"/><path class="sp" d="M${fixed(at.x - 1)} ${fixed(at.y)}h2M${to(at)}L${to(bow)}"/>
    ${isPicked ? html`<rect class="lb" x="${fixed(isRight ? at.x + 9 : at.x - 12 - wide)}" y="${fixed(at.y + 7)}" width="${fixed(wide + 4)}" height="14"/>` : NOTHING}
    <text class="nm" x="${fixed(at.x + (isRight ? 11 : -11))}" y="${fixed(at.y + 18)}" text-anchor="${isRight ? 'start' : 'end'}">${row.id}</text>
    ${station ? html`<circle class="hit" cx="${fixed(station.x)}" cy="${fixed(station.y)}" r="13"/>` : NOTHING}<circle class="hit" cx="${fixed(at.x)}" cy="${fixed(at.y)}" r="13"/></g>`;
}

/** The new station of a ship, not sent yet. */
function draftMark({ at, station }, isBad) {
  if (!station) return NOTHING;
  const end = p(station.bearingDeg, station.nm);
  return html`<g class="new${isBad ? ' no' : ''}"><path d="${at ? `M${to(p(at.bearingDeg, at.nm))}L${to(end)}` : ''}${cross(end, 7)}"/></g>`;
}

export function boardOf(look, rows, { picked, problems }) {
  const axis = axisOf(look), { formation, at } = look.picture, deckDeg = look.picture.deckDeg ?? 0;
  const bow = at && point(C, C, 20, at.headingDeg);
  return html`${GRID}${axis === null ? NOTHING : html`${lane(axis, formation)}${lane(turnOf(axis - deckDeg + 180), formation)}<path class="axis" d="M${C} ${C}L${to(p(axis, RINGS))}"/>`}
    <circle class="cv" cx="${C}" cy="${C}" r="8"/>${bow ? html`<path class="cv" d="M${C} ${C}L${to(bow)}"/>` : NOTHING}
    ${rows.map(r => shipMark(r, picked === r.id))}${rows.filter(r => r.isMoved).map(r => draftMark(r, Boolean(problems[r.id])))}
    <text class="bg" x="12" y="20">RINGS 1 NM</text>${axis === null ? NOTHING : html`<text class="bg" x="${SIZE - 12}" y="20" text-anchor="end">FOX CORPEN ${deg3(axis)}</text>`}`;
}

/** A point of the board, in its own units, as a bearing and miles; not beyond the last ring. */
export function placeAt(x, y) {
  const dx = x - C, dy = C - y;
  return { bearingDeg: (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360, nm: Math.min(RINGS, Math.hypot(dx, dy) / MILE) };
}
