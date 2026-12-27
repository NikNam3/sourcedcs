'use strict';

// The picture of FLIGHT DECK, after the table in flight deck control (Navy photo DVIDS 1548129): the deck with its lines, flat models of the jets
// with their side numbers, bow to the right. A tow's way is a line to the outline at its end, dashed while it waits; what is behind the jet is faint. Yellow is in the way of what comes next.
// An elevator that is not at the deck is a hole: an arrow while it moves, and the jets it carries or fetches.
//   deckPicture(look, { pick, drag }) -> markup for the svg     pick a jet's key · drag { jet, at } where it is held now, or null
//   metresAt(svg, event)   { f, r } under the pointer

import { html, NOTHING } from '../html.js';
import { JBD, LIFTS, paint } from './deck-paint-nimitz.js';
import { middleOf, shapeOf } from './deck-shapes.js';
import { comingOf, isInArea, isSoon, jetsOn, lands, launchOf, liftsOf, spotAt, standsOn } from './deck-model.js';

export const PICTURE_WIDE = 880, PICTURE_HIGH = 246;
const K = 2.5, MID_F = 5, MID_R = -1, RAD = Math.PI / 180;
const tenth = (v) => Number(v.toFixed(1));
const X = (f) => tenth(PICTURE_WIDE / 2 + (f - MID_F) * K), Y = (r) => tenth(PICTURE_HIGH / 2 + (r - MID_R) * K);
const STILL = paint(X, Y, K);

const line = (p) => p.map(([f, r], i) => `${i ? 'L' : 'M'}${X(f)} ${Y(r)}`).join('');
export function metresAt(svg, { clientX, clientY }) {
  const b = svg.getBoundingClientRect();
  return { f: ((clientX - b.left) / b.width * PICTURE_WIDE - PICTURE_WIDE / 2) / K + MID_F, r: ((clientY - b.top) / b.height * PICTURE_HIGH - PICTURE_HIGH / 2) / K + MID_R };
}

function shape(type, at, { isGoal = false, isSpread = false } = {}) {
  const { key, outline, top } = shapeOf(type, isSpread);
  return html`<g transform="translate(${X(at.f)} ${Y(at.r)}) rotate(${Math.round(at.h + 90)}) scale(${K})"><path class="${isGoal ? 'to' : 'ac'}" d="${outline}"/>${isGoal ? NOTHING : html`<path class="top ${key}" d="${top}"/>`}</g>`;
}
function named(side, type, { f, r, h }) {
  const m = middleOf(type);
  return html`<text x="${X(f - m * Math.cos(h * RAD))}" y="${tenth(Y(r - m * Math.sin(h * RAD)) + 3.2)}" text-anchor="middle">${side}</text>`;
}

/** A place keptFree free: where a player appears, or where the next one that has landed parks. */
function openPlace(no, { f, r, h }, isNext) {
  const at = (m, w = 0) => [f + m * Math.cos(h * RAD) - w * Math.sin(h * RAD), r + m * Math.sin(h * RAD) + w * Math.cos(h * RAD)], [x, y] = at(-1.5);
  return html`<g class="open ${isNext ? 'nx' : ''}"><path d="${line([at(no ? 2.6 : -4), at(8)])}${line([at(8, -2), at(8, 2)])}"/>${no ? html`<text x="${X(x)}" y="${tenth(Y(y) + 4)}" text-anchor="middle">${no}</text>` : NOTHING}</g>`;
}
function openPlaces(look, jets) {
  const { deckPlan, picture: { deck } } = look, next = deck.next.FA18 === null ? null : String(deck.next.FA18), keptFree = deckPlan.keep[look.facts.deckJets.values.setFor].map(String);
  const isFree = (no) => !jets.some(j => spotAt(look, j.at) === no), landing = lands(comingOf(look)) ? deck.landing : null, itsSpot = spotAt(look, landing);
  const spots = [...new Set([...keptFree.filter(isFree), ...(next ? [next] : []), ...(itsSpot ? [itsSpot] : [])])];
  return html`${spots.map((no) => { const [f, r, h] = deckPlan.spots[no]; return openPlace(no, { f, r, h }, no === next); })}${landing && !itsSpot ? openPlace('', landing, false) : NOTHING}`;
}

const ARROW = { GOING_DOWN: '▼ ', AT_HANGAR: '', GOING_UP: '▲ ' };
function lift({ no, state, sides }) {
  const area = LIFTS[no - 1], mid = (i) => area.reduce((sum, p) => sum + p[i], 0) / area.length;
  return html`<path class="hole ${ARROW[state] && 'mv'}" d="${line(area)}Z"/><text class="ln" x="${X(mid(0))}" y="${tenth(Y(mid(1)) + 3.5)}" text-anchor="middle">${ARROW[state]}${sides.join(' ')}</text>`;
}

/** The way cut where the jet is: [behind it, before it]. `done` 0 to 1 of its length. */
function cut(way, done) {
  const steps = way.slice(1).map((p, i) => Math.hypot(p[0] - way[i][0], p[1] - way[i][1]));
  let left = done * steps.reduce((a, b) => a + b, 0), i = 0;
  while (i < steps.length - 1 && left > steps[i]) left -= steps[i++];
  const part = steps[i] > 0 ? Math.min(1, left / steps[i]) : 0, at = [0, 1].map(k => way[i][k] + (way[i + 1][k] - way[i][k]) * part);
  return [[...way.slice(0, i + 1), at], [at, ...way.slice(i + 1)]];
}
const wayOf = (way, done = 0) => { const [behind, before] = cut(way, done); return html`${done > 0 ? html`<path class="way past" d="${line(behind)}"/>` : NOTHING}<path class="way" d="${line(before)}"/>`; };

function jet(look, j, { pick, isFouling }) {
  const isOnCatapult = Boolean(j.a && standsOn(look, j.a));
  const cls = ['jt', j.isCold ? '' : 'hot', j.key && j.key === pick ? 'pk' : '', isFouling(j) ? 'fo' : '', j.mark === 'DOWN' ? 'dn' : ''].filter(Boolean).join(' ');
  const way = j.isCold && j.to ? look.picture.deck.tows[j.side] ?? [[j.at.f, j.at.r], [j.to.f, j.to.r]] : null, isWaiting = look.picture.deck.waits?.includes(j.side) ?? j.queue !== null;
  return html`${way ? html`<g class="tow ${isWaiting ? 'wt' : ''}">${wayOf(way, j.at.done)}${shape(j.type, j.to, { isGoal: true })}</g>` : NOTHING}
    <g class="${cls}" data-jet="${j.key}">${shape(j.type, j.at, { isSpread: isOnCatapult })}${named(j.side, j.type, j.at)}</g>`;
}

export function deckPicture(look, { pick = null, drag = null } = {}) {
  const { deck } = look.picture;
  if (!deck || !look.deckPlan) return STILL;
  const jets = jetsOn(look), next = comingOf(look), isLanding = isSoon(look, next) && lands(next), isLaunching = isSoon(look, launchOf(look));
  const isFouling = (j) => isLanding && isInArea(look, j) && !(j.a?.facts.recovery.state === 'ABOARD');
  const isShut = (no) => isLaunching && deck.catapults[no].blocked.length > 0;
  return html`${STILL}${JBD.map(([f, r, l, w], i) => html`<text class="cn ${isShut(i + 1) ? 'no' : ''}" x="${X(f + l / 2)}" y="${tenth(Y(r + w / 2) + 4.5)}" text-anchor="middle">${i + 1}</text>`)}
    ${drag ? html`<path class="zone8" d="${look.deckPlan.zones[look.facts.deckJets.values.setFor].map(z => `${line(z)}Z`).join('')}"/>` : NOTHING}
    ${liftsOf(look).map(lift)}${openPlaces(look, jets)}${jets.map(j => jet(look, j, { pick, isFouling }))}
    ${drag ? html`<g class="dr">${shape(drag.jet.type, drag.at)}${named(drag.jet.side, drag.jet.type, drag.at)}</g>` : NOTHING}`;
}
