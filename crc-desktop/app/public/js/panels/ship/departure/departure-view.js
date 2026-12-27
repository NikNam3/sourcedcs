'use strict';

// DEPARTURE as markup, after the ISIS departure screen (Navy photo 020801-N-7871M-001; NAVEDTRA 14342 11-B-8, CV NATOPS 5.13, 6.10): those that
// leave, the tankers, the receivers, comments. Dotted: proposed, not given yet.

import { html, NOTHING } from '../html.js';
import { DASH, deg3, fuel, hhmm, shortType } from '../values.js';
import { blankLines, cellKey, headFact, factKey, minuteOf } from '../board-parts.js';
import { launchCase } from '../prifly/prifly-model.js';
import { isLow } from '../board/board-model.js';
import { startOf } from '../airplan/airplan-model.js';
import { launchOf, leavingLines, receiverLines, remarksOf, tankerLines, toGo } from './departure-model.js';

const LINES = 21, SPARE = 6, COMMENTS = 6;
const table = (columns, slot, title = null) => html`<table><colgroup>${columns.map(([w]) => (w ? html`<col style="width:${w}px">` : html`<col>`))}</colgroup><thead>${title ? html`<tr><th colspan="${columns.length}">${title}</th></tr>` : NOTHING}
  <tr>${columns.map(([, name, tip]) => html`<th title="${tip}">${name}</th>`)}</tr></thead><tbody data-s="${slot}"></tbody></table>`;
const LEAVING = [[44, 'EVT', 'Event'], [52, 'SIDE', 'Side number'], [62, 'TYPE', ''], [60, 'ATD', 'Time off'], [52, 'RAD', 'Departure radial'], [122, 'STAT', 'Last report'], [0, 'PROFILE', 'Level, or who has it']];
const TANKERS = [[44, 'SIDE', ''], [50, 'STAT', 'S: its hose works'], [78, 'ST/GIVE', 'Fuel, and what it can give, thousands of pounds'], [0, 'DOES', ''], [42, 'ANG', '']];
const RECEIVERS = [[44, 'SIDE', ''], [0, 'ST/TM', 'Fuel state, thousands of pounds, and when it was said'], [42, 'TKR', 'Its tanker']];

export const DEPARTURE_FRAME = html`<div class="twr isis departure"><div class="bhead" data-s="head"></div><div class="dcols"><div class="dl">${table(LEAVING, 'leaving')}<div class="dgo" data-s="togo"></div></div>
  <div class="dr"><div class="dt">${table(TANKERS, 'tankers', 'TANKERS')}${table(RECEIVERS, 'receivers', 'RECEIVERS')}</div><div class="notes"><h3>COMMENTS</h3><div data-s="notes"></div></div></div></div><div class="said" data-s="said"></div></div>`;

function head(look, may) {
  const w = launchOf(look), isOnWind = w?.openedAt != null, { brcDeg = null } = look.numbers ?? {}, inHg = look.picture.weather?.altimeterInHg;
  return html`${headFact('EVENT', w?.event ?? DASH)}<span><i>CASE</i><b class="cs">${launchCase(look)}</b><i>LAUNCH</i><b>${w ? hhmm(startOf(look, w)) : DASH}</b></span>
    ${factKey('radial', 'DRR:', deg3(look.facts.shipNumbers.values.departureDeg), { tip: 'Departure reference radial', off: !may('DRAD').hat })}
    ${headFact(isOnWind ? 'BRC:' : 'EBRC:', deg3(brcDeg), isOnWind ? 'Base recovery course' : 'Expected base recovery course')}${headFact('TIME', hhmm(look.now))}${headFact('ALT:', inHg?.toFixed(2) ?? DASH, 'Altimeter')}`;
}

/** What the pilot reports next, or who gets it next: dotted until it is said. */
const nameOf = (word) => word.replace(/^FC /, '').replaceAll('_', ' ');
const nextKey = ({ a, next }, tip) => (next.isAsked ? html`<small title="Offered: they do not have it yet">${nameOf(next.word)}</small>` : cellKey('next', a.id, nameOf(next.word), { cls: 'm-sug nx', tip }));
const stat = (l) => html`${l.report}${l.next?.on === l.a.id ? nextKey(l, 'Press when the pilot says so') : NOTHING}`;

function profile(l) {
  const { a, level, proposed, isMine, next, isDue } = l;
  const away = isDue ? html`<small title="Due regard">DUE</small>` : next && next.on !== a.id ? nextKey(l, next.word === 'DUE' ? 'Due regard' : 'Give it to them') : NOTHING;
  if (isMine) return html`${level === null ? NOTHING : cellKey('level', a.id, `FL${String(level).padStart(3, '0')}`)}${proposed === null ? NOTHING : cellKey('give', a.id, `FL${proposed}`, { cls: 'm-sug', tip: 'Give this level' })}${level === null && proposed === null ? cellKey('level', a.id, '') : NOTHING}${away}`;
  return a.holder === null || a.facts.launch.values.offAt === null ? NOTHING : html`<small>${a.holder.replaceAll('_', ' ')}</small>`;
}

const leaving = (look) => (l) => html`<tr class="${l.isGone ? 'gone' : ''}"><td>${l.event}</td><th scope="row">${l.a.facts.launch.values.offAt === null ? l.a.tag ?? DASH : cellKey('tell', l.a.id, l.a.tag ?? DASH, { tip: l.a.flight?.callsign ?? '' })}</th><td>${shortType(l.a.type)}</td><td>${l.offAt === null ? '' : hhmm(l.offAt)}</td>
  <td>${launchCase(look) === 1 || look.facts.shipNumbers.values.departureDeg === null ? '' : deg3(look.facts.shipNumbers.values.departureDeg)}</td><td>${stat(l)}</td><td>${profile(l)}</td></tr>`;

const STATE = { SWEET: ['S', 'ok'], SOUR: ['SOUR', 'attn'] };
function tanker(t) {
  const [word, cls] = STATE[t.state] ?? ['', ''];
  return html`<tr><th scope="row" title="${t.tip}">${t.side}</th><td>${word === 'S' ? cellKey('sour', t.a.id, word, { cls, tip: 'Press when its hose does not work' }) : html`<span class="${cls}">${word}</span>`}</td>
    <td>${t.fuelLb === null ? '' : `${fuel(t.fuelLb)}/${fuel(t.giveLb)}`}</td><td>${t.does}</td><td>${t.altFt === null ? '' : cellKey('altitude', t.a.id, (t.altFt / 1000).toFixed(1))}</td></tr>`;
}
const receiver = (r) => html`<tr><th scope="row">${r.a.tag ?? DASH}</th><td><span class="${isLow(r.a) ? 'em' : ''}">${fuel(r.fuelLb)}</span>${r.fuelAt === null ? '' : `/${minuteOf(r.fuelAt)}`}</td>
  <td class="${r.isOnHose ? 'hose' : ''}">${cellKey('tanker', r.a.id, r.tanker ?? '', { cls: r.isHawked ? 'hawk' : '', tip: r.isOnHose ? 'On the hose' : r.isHawked ? 'The tanker comes to it' : '' })}</td></tr>`;

export function departureSlots(look, may) {
  const [rows, tankers, receivers, notes, go] = [leavingLines(look), tankerLines(look), receiverLines(look), remarksOf(look), toGo(look)];
  return {
    head: head(look, may), leaving: html`${rows.map(leaving(look))}${blankLines(LINES - rows.length, LEAVING.length)}`,
    tankers: html`${tankers.map(tanker)}${blankLines(SPARE - tankers.length, TANKERS.length)}`, receivers: html`${receivers.map(receiver)}${blankLines(SPARE - receivers.length, RECEIVERS.length)}`,
    notes: html`${notes.map(n => html`<button type="button" data-a="remark" data-v="${n.a.id}">${n.text}</button>`)}${Array.from({ length: Math.max(0, COMMENTS - notes.length) }, () => html`<p></p>`)}`,
    togo: html`${go.isComplete ? html`<b class="lc" title="Launch complete">L/C</b>` : NOTHING}<i>TO GO</i><b>${go.left}</b>`,
  };
}
