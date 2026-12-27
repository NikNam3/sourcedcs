'use strict';

// What stands over the picture of the ship's air radar: areas, rings, the Position's yellow lines, the aircraft with their labels.

import { html, NOTHING } from '../html.js';
import { fixed } from '../dial.js';
import { areaLines } from './area-lines.js';
import { edgeAt, frameLines, SIZE, takenBy } from './air-frame.js';
import { marksOf } from './air-marks.js';
import { labelOf, tankerOf } from './air-tracks.js';
import { words } from './controls.js';
import { findRoom } from './label-room.js';
import { wayOf } from './sea-plane.js';

const CHAR_PX = 7.3, LABEL_PX = 26;
const xy = (p) => p.map(fixed).join(' '), path = (points, cls = 'rl') => html`<path class="${cls}" d="M${points.map(xy).join('L')}"/>`;
const beside = ([x, y], deg, px) => { const w = wayOf(deg + 90, px); return [x + w.dx, y - w.dy]; };
const beyond = (nm, g) => nm * g.perNm > SIZE;

/** The yellow lines, what stands on them, and the room that takes. */
function drawMarks(m, g) {
  const at = (deg, nm) => g.at(wayOf(deg, nm)), taken = [], over = [];
  const word = (p, text, cls, w) => { if (!g.isInside(p, 8)) return; taken.push([p[0] - w / 2, p[1] - 7, w, 14]); over.push(words(p[0], p[1] + 4, text, cls, 'middle')); };
  let before = null;
  for (const [deg, nm, name] of m.ticks) {
    const p = beside(at(deg, nm), deg, -15);
    if (before && Math.hypot(p[0] - before[0], p[1] - before[1]) < 15) continue;
    before = p;
    word(p, name, 'mk', 18);
  }
  for (const { deg, nm, name } of m.ghosts) {
    const p = at(deg, nm);
    if (!g.isInside(p, 8)) continue;
    over.push(html`<circle class="gh" cx="${fixed(p[0])}" cy="${fixed(p[1])}" r="6"/>`);
    word(beside(p, deg, -30), name, 'mg', 26);
  }
  for (const { deg, nm, text, isTight } of m.gaps) word(beside(at(deg, nm), deg, 16), text, isTight ? 'mw' : 'mn', 26);
  const under = [...m.rays.map(([deg, from, to]) => path([at(deg, from), beyond(to, g) ? edgeAt(g.ship, deg) : at(deg, to)])),
    ...m.arcs.map(([nm, from, to]) => path(Array.from({ length: 121 }, (_, i) => at(from + (to - from) * i / 120, nm)))),
    ...m.ticks.map(([deg, nm]) => path([beside(at(deg, nm), deg, -5), beside(at(deg, nm), deg, 5)])), ...m.loops.map(line => path(line.map(g.at), 'rl lo'))];
  return { under, over, taken };
}

const marked = (parts) => parts.filter(p => p.text !== '').map((p, i) => html`<tspan class="${p.isWarning ? 'wn' : ''}">${i ? ' ' : ''}${p.text}</tspan>`);

function aircraft({ c, p, label, isPicked }, { g, set, taken }) {
  const [x, y] = p, lines = [[{ text: label.side }, { text: label.fuel, isWarning: label.isLow }], [{ text: label.altitude }, ...label.notes.map(text => ({ text })), { text: label.late, isWarning: true }]].map(l => l.filter(q => q.text !== '')).filter(l => l.length);
  const w = Math.max(...lines.map(l => l.map(q => q.text).join(' ').length)) * CHAR_PX, room = findRoom(p, w, LABEL_PX, taken, g.isInside), ahead = c.kt === null ? null : wayOf(c.courseDeg, c.kt * set.vector / 60 * g.perNm), long = ahead ? Math.hypot(ahead.dx, ahead.dy) : 0;
  if (room) taken.push(room.box);
  const from = room && Math.hypot(room.end[0] - x, room.end[1] - y), onRing = (q, r) => [x + (q[0] - x) / r * 3, y + (q[1] - y) / r * 3];
  return html`<g class="${label.isMine || label.isBright ? 'mi' : 'el'} can" data-a="contact" data-v="${c.id}"><circle class="hit" cx="${fixed(x)}" cy="${fixed(y)}" r="10"/><circle cx="${fixed(x)}" cy="${fixed(y)}" r="3"/>
    ${long > 5 ? path([onRing([x + ahead.dx, y - ahead.dy], long), [x + ahead.dx, y - ahead.dy]], 've') : NOTHING}${isPicked ? html`<path d="M${fixed(x - 9)} ${fixed(y - 5)}v-4h4m10 0h4v4m0 10v4h-4m-10 0h-4v-4"/>` : NOTHING}
    ${room ? html`${path([onRing(room.end, from), room.end], '')}<rect class="hit" x="${fixed(room.box[0])}" y="${fixed(room.box[1])}" width="${fixed(w)}" height="${LABEL_PX}"/>${lines.map((l, i) => words(room.box[0], room.box[1] + 11 + i * 13, marked(l)))}` : NOTHING}</g>`;
}

/** @param {object} screen radar-screen.js @param {{ kind: string, toTrue, toMagnetic, clip: string, mayDivert: boolean }} o */
export function airLines(look, screen, { kind, toTrue, toMagnetic, clip, mayDivert }) {
  const { set, seen } = screen, g = screen.geo(), { at, diverts } = look.picture, marks = drawMarks(marksOf(kind, look, toTrue), g), [sx, sy] = g.ship;
  const all = screen.contacts.filter(c => !c.isShip && seen.has(c.id)), drawn = all.map(c => ({ c, p: g.at(seen.get(c.id)), label: labelOf(c, { kind, look }), isPicked: c.id === set.pick })).filter(d => g.isInside(d.p, 4))
    .sort((a, b) => b.label.isMine - a.label.isMine || String(a.label.side).localeCompare(String(b.label.side)));
  const picked = all.find(c => c.id === set.pick) ?? null, tanker = tankerOf(picked?.a, all), rings = set.rings ? Array.from({ length: Math.floor(g.range * 2.5 / set.rings) }, (_, i) => (i + 1) * set.rings * g.perNm) : [];
  const read = (c) => c && { c, seen: seen.get(c.id), ...labelOf(c, { kind, look }) }, taken = [[sx - 9, sy - 11, 18, 22], ...takenBy(diverts), ...marks.taken, ...drawn.map(({ p }) => [p[0] - 5, p[1] - 5, 10, 10])];
  return html`<g clip-path="url(#${clip})">${areaLines(at).map(l => path(l.map(g.at), 'ar'))}${rings.map(r => html`<circle class="rr" cx="${fixed(sx)}" cy="${fixed(sy)}" r="${fixed(r)}"/>`)}${marks.under}
      <path class="sh" transform="translate(${xy(g.ship)}) rotate(${fixed(at.headingDeg)})" d="M-3 7V-5L0 -9L3 -5V7Z"/>
      ${set.mark ? html`${path([g.ship, edgeAt(g.ship, set.mark.deg)], 'eb')}<circle class="eb" cx="${fixed(sx)}" cy="${fixed(sy)}" r="${fixed(set.mark.nm * g.perNm)}"/>` : NOTHING}
      ${tanker ? path([g.at(seen.get(tanker.id)), g.at(seen.get(picked.id))], 'tie') : NOTHING}${drawn.map(d => aircraft(d, { g, set, taken }))}${marks.over}</g>
    ${frameLines(look, { set, geo: g, toTrue, toMagnetic, one: read(picked), tanker: read(tanker), mayDivert })}`;
}
