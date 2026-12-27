'use strict';

// The STATUS BOARD as markup, after the ISIS status screens (Navy photo 020801-N-7871M-001, DVIDS 1548126).

import { html, NOTHING } from '../html.js';
import { cellKey } from '../board-parts.js';
import { DASH, fuel, hhmm, shortType } from '../values.js';
import { launchCase, recoveryCase } from '../prifly/prifly-model.js';
import { eventsOf } from './board-model.js';

export const BOARD_FRAME = html`<div class="twr isis sboard"><table class="evs"><tbody data-s="events"></tbody></table><div class="lines"><table><colgroup>${[52, 62, 142, 72, 42, 72, 62, 100, 0, 72].map(w => (w ? html`<col style="width:${w}px">` : html`<col>`))}</colgroup>
  <thead><tr>${[['EVT', 'Event'], ['SIDE', 'Side number'], ['CALLSIGN', ''], ['TYPE', ''], ['UP', 'Up and ready'], ['ATD', 'Time off'], ['SIDE', 'Side number'], ['FUEL', 'Fuel state, thousands of pounds'], ['PROFILE', ''], ['ATA', 'Time aboard']]
    .map(([name, tip]) => html`<th title="${tip}">${name}</th>`)}</tr></thead><tbody data-s="lines"></tbody></table></div><div class="said" data-s="said"></div></div>`;

const LINES = 24, COLUMNS = 10;
const EMPTY = html`<tr>${Array.from({ length: COLUMNS }, () => html`<td></td>`)}</tr>`;
const time = (ms) => (ms === null ? DASH : hhmm(ms));

const event = (look) => (e) => html`<tr><td>EVENT <b>${e.event ?? DASH}</b></td><td class="${e.launch.isLive ? 'live' : ''}">CASE <b class="cs">${launchCase(look)}</b> LAUNCH <b>${time(e.launch.at)}</b></td>
  <td class="${e.recovery.isLive ? 'live' : ''}">CASE <b class="cs">${recoveryCase(look)}</b> RECOVERY <b>${time(e.recovery.at)}</b></td><td>TO GO <b>${e.toGo}</b></td></tr>`;

/** A value that is written by a press on it, else as it stands. */
const cell = (l, a, value, isOpen, tip) => html`<td${isOpen ? html` data-a="${a}" data-v="${l.id}" tabindex="0" class="wr" title="${tip}"` : NOTHING}>${value}</td>`;

/** Dotted until the pilot says it, for who may say it; one press. */
function up(l, canWrite) {
  if (l.up === null) return html`<td></td>`;
  return l.up ? html`<td title="Up and ready">\u2713</td>` : cell(l, 'up', canWrite ? html`<span class="m-sug">UP</span>` : '', canWrite, 'Press when the pilot says he is up and ready');
}

function line(l, may) {
  const canWrite = (word) => l.canTell && Boolean(may(word, l.id).hat);
  const side = html`<th scope="row"${l.canTell ? html` data-a="side" data-v="${l.id}" tabindex="0" class="wr" title="${l.squawk === null ? 'Side number' : `Side number, squawk ${l.squawk}`}"` : NOTHING}><span class="${l.tone === 'em' ? 'em' : ''}">${l.side ?? DASH}</span></th>`;
  return html`<tr${l.canTell ? html` data-a="tell" data-v="${l.id}" class="can"` : l.isGone ? html` class="gone"` : NOTHING}>${cell(l, 'event', l.event ?? DASH, canWrite('EVT'), 'Event')}${side}${cell(l, 'callsign', l.callsign, l.canTell && l.callsign !== null, 'Callsign')}<td>${shortType(l.type)}</td>${up(l, canWrite('UP'))}<td>${l.offAt === null ? '' : hhmm(l.offAt)}</td>${side}
    ${cell(l, 'fuel', l.fuelLb === null ? NOTHING : html`<span class="${l.isLow ? 'em' : ''}">${fuel(l.fuelLb)}</span>`, canWrite('FUEL'), 'Fuel state, thousands of pounds')}<td>${l.isOffered ? cellKey('take', l.id, 'TAKE IT', { cls: 'm-sug', tip: 'Another controller gives it to you' }) : html`<span class="${l.tone === 'ask' ? 'ask' : ''}">${l.profile}</span>`}</td><td>${l.aboardAt === null ? '' : hhmm(l.aboardAt)}</td></tr>`;
}

const nobody = () => ({ hat: null });
export function boardSlots(look, may = nobody) {
  const events = eventsOf(look), rows = events.flatMap((e, i) => [...(i ? [EMPTY] : []), ...e.lines.map(l => line(l, may))]);
  const blanks = (n) => Array.from({ length: Math.max(0, n) }, () => EMPTY);
  return { events: html`${events.map(event(look))}${Array.from({ length: 3 - events.length }, () => html`<tr><td></td><td></td><td></td><td></td></tr>`)}`, lines: html`${rows}${blanks(LINES - rows.length)}` };
}
