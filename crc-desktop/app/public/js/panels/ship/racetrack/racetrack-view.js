'use strict';

// RACETRACK as markup, after the ISIS racetrack screen on Carl Vinson (DVIDS 1548129, 1548132): side number, approach channel, fuel under it.

import { html, NOTHING } from '../html.js';
import { fixed } from '../dial.js';
import { deg3, fuel, hhmm } from '../values.js';
import { recoveryCase } from '../prifly/prifly-model.js';
import { isEmergency, isLow } from '../board/board-model.js';
import { AGAIN, FINAL, HULL, LINES, MILES, VISUAL } from './track-lines.js';
import { sortedOut } from './racetrack-model.js';

export const RACETRACK_FRAME = html`<div class="twr isis race"><div class="ship-fit" style="--ratio:614/810"><svg viewBox="0 0 614 810" data-s="picture"></svg></div><div class="said" data-s="said"></div></div>`;

const GAP = 40, LABEL = { wide: 78, high: 38 };
const STACK_MOST = 8, WAITING_MOST = 5;
const JET = 'M0-9L2-3L9 2V4L2 2L1.500 7L4 9V10H-4V9L-1.500 7L-2 2L-9 4V2L-2-3Z';

const words = (x, y, text, cls = '', anchor = 'start') => html`<text class="${cls}" x="${fixed(x)}" y="${fixed(y)}" text-anchor="${anchor}">${text}</text>`;
const jet = (x, y, turn, tone = '') => html`<path class="pl ${tone}" d="${JET}" transform="translate(${fixed(x)} ${fixed(y)}) rotate(${turn.toFixed(0)})"/>`;
const toneOf = (a) => (isEmergency(a) ? 'em' : a.mark ? 'ask' : '');

/** Side number with the approach's letter, the fuel under it, or a word in its place. */
function label(a, look, x, y, { isLeft = false, under = null } = {}) {
  const { approach, fuelLb, wavedOff } = a.facts.recovery.values, anchor = isLeft ? 'end' : 'start', word = under ?? (wavedOff ? 'WAVE OFF' : null);
  return html`<g class="can" data-a="tell" data-v="${a.id}"><rect class="hit" x="${fixed(isLeft ? x - 74 : x - 4)}" y="${fixed(y - 18)}" width="${LABEL.wide}" height="${LABEL.high}"/>
    ${words(x, y - 2, `${a.tag ?? '?'}${approach && recoveryCase(look) === 3 ? ` ${approach}` : ''}`, `sd ${toneOf(a)}`, anchor)}${words(x, y + 16, word ?? fuel(fuelLb), word === null && isLow(a) ? 'low' : '', anchor)}</g>`;
}

/** The jets of one line, the first one first; one too close behind is drawn a label's height back. A label goes to the other side when one is there. */
function run(track, jets, look, taken) {
  let before = Infinity;
  return jets.map(({ a, spot }) => ({ a, far: track.at(spot.name, spot.share) })).sort((p, q) => q.far - p.far).map(({ a, far }) => {
    before = Math.min(far, before - GAP);
    if (before < -GAP) return NOTHING;
    const p = track.place(before), hits = (isLeft) => { const x = isLeft ? p.x - 85 : p.x + 11; return taken.some(t => Math.abs(x - t.x) < LABEL.wide && Math.abs(p.y - t.y) < LABEL.high); };
    const isLeft = hits(p.isLeft) && !hits(!p.isLeft) ? !p.isLeft : p.isLeft;
    taken.push({ x: isLeft ? p.x - 85 : p.x + 11, y: p.y });
    return html`${jet(p.x, p.y, p.turn, toneOf(a))}${label(a, look, p.x + (isLeft ? -15 : 15), p.y, { isLeft })}`;
  });
}

const BASE = html`<path class="ln" d="${LINES}"/>${MILES.map(([x, y, n]) => html`<path class="ln" d="M${x - 5} ${y}h10"/>${words(x - 9, y + 5, n, 'mi', 'end')}`)}<path class="hull" d="${HULL}"/>`;

export function racetrackSlots(look) {
  const { onLines, stack, waiting, toGo } = sortedOut(look), taken = [], on = (track) => run(track, onLines.filter(x => x.spot.track === track), look, taken);
  const { brcDeg = null, finalDeg = null } = look.numbers ?? {}, isByEye = recoveryCase(look) < 3, bearing = isByEye ? brcDeg : finalDeg;
  const angels = (a) => { const alt = a.flight?.facts.vertical.values.alt ?? null; return alt === null ? '' : `A${Math.round(alt / 10)}`; };
  return { picture: html`${BASE}${[FINAL, VISUAL, AGAIN].map(on)}
    ${stack.slice(0, STACK_MOST).map((a, i) => html`<g class="can" data-a="tell" data-v="${a.id}"><rect class="hit" x="12" y="${52 + i * 44}" width="60" height="40"/>${words(16, 68 + i * 44, a.tag ?? '?', 'sd hold')}${words(16, 86 + i * 44, angels(a), 'gn')}</g>`)}
    ${stack.length > STACK_MOST ? words(16, 68 + STACK_MOST * 44, `+${stack.length - STACK_MOST}`, 'mi') : NOTHING}
    ${waiting.slice(0, WAITING_MOST).map((a, i) => html`${jet(512, 74 + i * 52, 0, toneOf(a))}${label(a, look, 527, 74 + i * 52, { under: a.mark ? 'WHO' : null })}`)}
    ${words(16, 26, hhmm(look.now), 'clk')}${bearing === null ? NOTHING : words(598, 26, `${isByEye ? 'BRC' : 'FB'} ${deg3(bearing)}`, 'sd', 'end')}${words(16, 772, 'TO GO', 'mi')}${words(16, 796, toGo, 'clk')}` };
}
