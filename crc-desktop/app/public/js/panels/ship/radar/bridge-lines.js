'use strict';

// What stands over the picture of RADAR, the bridge's surface radar. Symbols: IMO SN.1/Circ.243/Rev.2 (tracked ship: small circle with a dashed
// vector; picked: four corners; dangerous: bold red, flashing until acknowledged; route: dotted, turns as circles; bearing line and range marker
// dashed). Boxes after the captures in NTSB MAR-20/02 fig. 6.

import { html, NOTHING } from '../html.js';
import { fixed, onDial, turnOf } from '../dial.js';
import { hhmm } from '../values.js';
import { box, bar, pair, words } from './controls.js';
import { areaLines } from './area-lines.js';
import { bearingOf, milesOf, wayOf } from './sea-plane.js';
import { routeAhead } from './route-line.js';

export const BRIDGE_SIZE = 680, BRIDGE_INSET = 48, SCALES = [0.75, 1.5, 3, 6, 12, 24, 48, 96];
const RINGS = [0.25, 0.25, 0.5, 1, 2, 4, 8, 16], C = BRIDGE_SIZE / 2, R = C - BRIDGE_INSET;
/** A stranger that comes nearer than this within this time is dangerous. */
const CLOSE = { nm: 2, min: 30 };
const xy = (p) => p.map(fixed).join(' '), deg1 = (d) => fixed(d % 360).padStart(5, '0');
const path = (points, cls) => html`<path class="${cls}" d="M${points.map(xy).join('L')}"/>`;

const COMPASS = html`<circle class="cs" cx="${C}" cy="${C}" r="${R}"/><path class="cs" d="${Array.from({ length: 360 }, (_, b) => `M${onDial(C, C, R, b)}L${onDial(C, C, R + (b % 10 ? (b % 5 ? 3 : 5) : 8), b)}`).join('')}"/>
  ${Array.from({ length: 36 }, (_, i) => { const [x, y] = onDial(C, C, R + 20, i * 10).split(' ').map(Number); return words(x, y + 3.5, String(i * 10).padStart(3, '0'), 'bs', 'middle'); })}`;

export const isDangerous = (contact, track) => !contact.isEscort && Boolean(track?.cpa) && track.cpa.nm < CLOSE.nm && track.cpa.min > 0 && track.cpa.min < CLOSE.min;

/** The one the readings are of: the picked one, else the stranger that comes closest. */
export function readOf(contacts, tracks, pick) {
  const near = (c) => { const { cpa } = tracks.get(c.id); return !cpa ? 98 : cpa.min > 0 ? cpa.nm : 99; };
  return contacts.find(c => c.id === pick) ?? contacts.filter(c => !c.isEscort).sort((a, b) => near(a) - near(b))[0] ?? null;
}

function route(look, g) {
  const { line, turns } = routeAhead(look.steering, look.picture.at, look.now), named = [];
  const marks = turns.map((t) => {
    const p = g.at(t), hasRoom = g.range <= 24 && !named.some(q => Math.abs(q[0] - p[0]) < 32 && Math.abs(q[1] - p[1]) < 13);
    if (hasRoom) named.push(p);
    return html`<circle class="wp" cx="${fixed(p[0])}" cy="${fixed(p[1])}" r="4"/>${hasRoom ? words(p[0] + 8, p[1] + 13, hhmm(t.at), 'ro') : NOTHING}`;
  });
  return html`${line.length > 1 ? path(line.map(g.at), 'rt') : NOTHING}${marks}`;
}

/** The ways that must be free of ships while the deck is open: ahead for a launch, astern along the final bearing for a recovery. */
function lanes({ picture, windows }, g) {
  const { formation, deckDeg } = picture;
  if (!formation || formation.axisDeg === null) return NOTHING;
  const next = windows[0], lane = (deg) => [-90, 90].map((side) => { const off = wayOf(deg + side, formation.fairwayHalfNm), out = wayOf(deg, formation.fairwayNm); return path([off, { dx: off.dx + out.dx, dy: off.dy + out.dy }].map(g.at), 'ln'); });
  return html`${lane(formation.axisDeg)}${next && next.kind !== 'LAUNCH' ? lane(turnOf(formation.axisDeg - deckDeg + 180)) : NOTHING}`;
}

function contactMark(c, g, { track, seen, isRead, vectorMin, isAcked }) {
  const [x, y] = g.at(seen), red = isDangerous(c, track) ? `dg ${isAcked ? '' : 'fl'}` : '';
  const ahead = track.kt === undefined ? null : wayOf(track.courseDeg, track.kt * vectorMin / 60);
  return html`<g class="tg ${red}" data-a="contact" data-v="${c.id}"><circle class="${track.stage === 'STEADY' ? '' : 'aq'}" cx="${fixed(x)}" cy="${fixed(y)}" r="6"/>
    ${ahead ? html`<path class="ve" d="M${fixed(x)} ${fixed(y)}l${fixed(ahead.dx * g.perNm)} ${fixed(-ahead.dy * g.perNm)}"/>` : NOTHING}
    ${isRead ? html`<path d="M${fixed(x - 11)} ${fixed(y - 6)}v-5h5m12 0h5v5m0 12v5h-5m-12 0h-5v-5"/>` : NOTHING}
    ${g.range > 24 ? NOTHING : words(x + 14, y + 15, c.name)}<rect class="hit" x="${fixed(x - 11)}" y="${fixed(y - 11)}" width="22" height="22"/></g>`;
}

function readings(c, seen, track, set, g) {
  const at = (y, name, value, cls) => pair(BRIDGE_SIZE - 122, BRIDGE_SIZE - 8, y, name, value, cls), red = c && isDangerous(c, track) ? 'rd' : '';
  const cursor = set.cursor && g.wayAt(set.cursor);
  return html`${c ? html`${words(BRIDGE_SIZE - 122, 18, c.name, 'hi')}${at(33, 'BRG', deg1(bearingOf(seen)))}${at(48, 'RNG', milesOf(seen).toFixed(2))}
      ${track.cpa ? html`${at(63, 'CSE', deg1(track.courseDeg))}${at(78, 'SPD', fixed(track.kt))}${at(93, 'CPA', track.cpa.nm.toFixed(2), red)}${at(108, 'TCPA', (track.cpa.min < 0 ? '-' : '') + String(Math.min(99, Math.abs(Math.round(track.cpa.min)))).padStart(2, '0'), red)}` : NOTHING}` : NOTHING}
    ${set.mark ? html`${at(BRIDGE_SIZE - 53, 'EBL', deg1(set.mark.deg))}${at(BRIDGE_SIZE - 38, 'VRM', set.mark.nm.toFixed(2))}` : NOTHING}
    ${cursor ? html`${at(BRIDGE_SIZE - 23, 'CURSOR', deg1(bearingOf(cursor)))}${words(BRIDGE_SIZE - 8, BRIDGE_SIZE - 8, milesOf(cursor).toFixed(2), '', 'end')}` : NOTHING}`;
}

const controls = (set, range) => html`${box('out', 8, 8, 20, '\u2212', 'Longer range')}${words(52, 23, range, 'big', 'middle')}${box('in', 76, 8, 20, '+', 'Shorter range')}
  ${words(8, 42, `RINGS ${RINGS[set.scale]} NM`, 'k')}${words(8, 57, 'N UP', 'k')}${bar('GAIN', 8, BRIDGE_SIZE - 53, set.gain, 'Gain')}${bar('SEA', 8, BRIDGE_SIZE - 38, set.sea, 'Sea clutter suppression')}
  ${box('trail', 6, BRIDGE_SIZE - 31, 70, `TRAIL ${set.trail || 'OFF'}`, 'Trails, minutes')}${box('vector', 78, BRIDGE_SIZE - 31, 56, `VECT ${set.vector}`, 'Vectors, minutes')}`;

/** @param {object} screen radar-screen.js @param {Set<string>} acked the dangerous ones somebody has pressed */
export function bridgeLines(look, screen, acked) {
  const { set, seen } = screen, g = screen.geo(), { at } = look.picture, tracks = screen.tracks(), shown = screen.contacts.filter(c => seen.has(c.id) && tracks.has(c.id));
  const one = readOf(shown, tracks, set.pick), rings = Array.from({ length: Math.round(g.range / RINGS[set.scale]) - 1 }, (_, i) => (i + 1) * RINGS[set.scale] * g.perNm), heading = at.headingDeg;
  return html`<g clip-path="url(#ship-ppi)">${areaLines(at).map(l => path(l.map(g.at), 'ar'))}${rings.map(r => html`<circle class="rr" cx="${C}" cy="${C}" r="${fixed(r)}"/>`)}${lanes(look, g)}${route(look, g)}
      <path class="hl" d="M${C} ${C}L${onDial(C, C, R, heading)}M${onDial(C, C, 9, heading - 90)}L${onDial(C, C, 9, heading + 90)}"/>
      ${set.mark ? html`<path class="eb" d="M${C} ${C}L${onDial(C, C, R, set.mark.deg)}"/><circle class="eb" cx="${C}" cy="${C}" r="${fixed(set.mark.nm * g.perNm)}"/>` : NOTHING}
      ${shown.filter(c => milesOf(seen.get(c.id)) < g.range).map(c => contactMark(c, g, { track: tracks.get(c.id), seen: seen.get(c.id), isRead: c === one, vectorMin: set.vector, isAcked: acked.has(c.id) }))}</g>
    ${COMPASS}${controls(set, g.range)}${readings(one, one && seen.get(one.id), one && tracks.get(one.id), set, g)}`;
}
