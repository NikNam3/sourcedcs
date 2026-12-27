'use strict';

// The STATUS BOARD as markup, after the ISIS status screens (Navy photo 020801-N-7871M-001, DVIDS 1548126).

import { html, NOTHING } from '../html.js';
import { DASH, fuel, hhmm, shortType } from '../values.js';
import { launchCase, recoveryCase } from '../prifly/prifly-model.js';
import { eventsOf } from './board-model.js';

export const BOARD_FRAME = html`<div class="twr isis sboard"><table class="evs"><tbody data-s="events"></tbody></table><div class="lines"><table><colgroup>${[52, 62, 142, 72, 72, 62, 100, 0, 72].map(w => (w ? html`<col style="width:${w}px">` : html`<col>`))}</colgroup>
  <thead><tr>${[['EVT', 'Event'], ['SIDE', 'Side number'], ['CALLSIGN', ''], ['TYPE', ''], ['ATD', 'Time off'], ['SIDE', 'Side number'], ['FUEL', 'Fuel state, thousands of pounds'], ['PROFILE', ''], ['ATA', 'Time aboard']]
    .map(([name, tip]) => html`<th title="${tip}">${name}</th>`)}</tr></thead><tbody data-s="lines"></tbody></table></div><div class="said" data-s="said"></div></div>`;

const LINES = 24, COLUMNS = 9;
const EMPTY = html`<tr>${Array.from({ length: COLUMNS }, () => html`<td></td>`)}</tr>`;
const time = (ms) => (ms === null ? DASH : hhmm(ms));

const event = (look) => (e) => html`<tr><td>EVENT <b>${e.event ?? DASH}</b></td><td class="${e.launch.isLive ? 'live' : ''}">CASE <b class="cs">${launchCase(look)}</b> LAUNCH <b>${time(e.launch.at)}</b></td>
  <td class="${e.recovery.isLive ? 'live' : ''}">CASE <b class="cs">${recoveryCase(look)}</b> RECOVERY <b>${time(e.recovery.at)}</b></td><td>TO GO <b>${e.toGo}</b></td></tr>`;

function line(l) {
  const side = html`<th scope="row"><span class="${l.tone === 'em' ? 'em' : ''}">${l.side ?? DASH}</span></th>`;
  return html`<tr${l.canTell ? html` data-a="tell" data-v="${l.id}" class="can"` : html` class="gone"`}><td>${l.event}</td>${side}<td>${l.callsign}</td><td>${shortType(l.type)}</td><td>${l.offAt === null ? '' : hhmm(l.offAt)}</td>${side}
    <td>${l.fuelLb === null ? NOTHING : html`<span class="${l.isLow ? 'em' : ''}">${fuel(l.fuelLb)}</span>`}</td><td><span class="${l.tone === 'ask' ? 'ask' : ''}">${l.profile}</span></td><td>${l.aboardAt === null ? '' : hhmm(l.aboardAt)}</td></tr>`;
}

export function boardSlots(look) {
  const events = eventsOf(look), rows = events.flatMap((e, i) => [...(i ? [EMPTY] : []), ...e.lines.map(line)]);
  const blanks = (n) => Array.from({ length: Math.max(0, n) }, () => EMPTY);
  return { events: html`${events.map(event(look))}${Array.from({ length: 3 - events.length }, () => html`<tr><td></td><td></td><td></td><td></td></tr>`)}`, lines: html`${rows}${blanks(LINES - rows.length)}` };
}
