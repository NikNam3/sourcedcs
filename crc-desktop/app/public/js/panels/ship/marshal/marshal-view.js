'use strict';

// MARSHAL as markup: the marshal status board of the carrier's control room, column for column (Naval Postgraduate School thesis, Jensen and
// Spegele, 1988, appendix A), in the look of the ISIS screens that replaced the boards. Dotted: proposed, not given yet.

import { html, NOTHING } from '../html.js';
import { DASH, deg3, fuel, hhmm } from '../values.js';
import { blankLines, cellKey, headFact, factKey, angels, minuteOf } from '../board-parts.js';
import { deckReadyAt, nextRecovery, recoveryCase } from '../prifly/prifly-model.js';
import { linesOf } from './marshal-model.js';

const LINES = 20;
const COLUMNS = [[58, 'SIDE', 'Side number'], [98, 'ST/TM', 'Fuel state, thousands of pounds, and when it was said'], [54, 'RAD', 'Marshal radial'], [54, 'DME', ''], [52, 'ANG', 'Angels'], [96, 'EAT', 'Expected approach time'],
  [46, 'APP', 'Approach A or B'], [72, 'HD/TM', 'Established since'], [90, 'COM/TM', 'Commenced at'], [58, 'SIDE', 'Side number'], [0, 'RMK', '']];

export const MARSHAL_FRAME = html`<div class="twr isis marshal"><div class="bhead" data-s="head"></div><div class="lines"><table><colgroup>${COLUMNS.map(([w]) => (w ? html`<col style="width:${w}px">` : html`<col>`))}</colgroup>
  <thead><tr>${COLUMNS.map(([, name, tip]) => html`<th title="${tip}">${name}</th>`)}</tr></thead><tbody data-s="lines"></tbody></table></div><div class="said" data-s="said"></div></div>`;

const cell = (a, line, text, more) => cellKey(a, line.a.id, text, more);

function approachTime(line) {
  const given = line.approachAt === null ? NOTHING : cell('eat', line, minuteOf(line.approachAt), { cls: line.isTimeOff ? 'attn' : '', tip: line.isTimeOff ? 'In no recovery' : hhmm(line.approachAt) });
  if (line.proposedAt !== null) return html`${given}${cell('give', line, minuteOf(line.proposedAt), { cls: 'm-sug', tip: 'Give this time' })}`;
  return line.approachAt === null && line.isWaiting ? cell('eat', line, '') : given;
}

const row = (look) => (line) => {
  const { a } = line, { fuelLb, fuelAt, approach, establishedAt, commencedAt } = a.facts.recovery.values, byCase = recoveryCase(look), has = line.isWaiting;
  const side = html`<th scope="row"><button type="button" data-a="tell" data-v="${a.id}" title="${a.flight?.callsign ?? ''}">${a.tag ?? DASH}</button></th>`;
  return html`<tr class="${line.isGone ? 'gone' : ''}">${side}<td>${cell('fuel', line, fuel(fuelLb))}${fuelAt === null ? NOTHING : html`<i>/</i>${minuteOf(fuelAt)}`}</td>
    <td>${line.dme === null ? '' : deg3(look.numbers?.marshalDeg)}</td><td>${line.dme ?? ''}</td><td>${has ? cell('ang', line, angels(line.level)) : angels(line.level)}</td><td>${byCase === 1 ? NOTHING : has ? approachTime(line) : minuteOf(line.approachAt)}</td>
    <td>${byCase === 3 && line.approachAt !== null ? cell('app', line, approach ?? '') : NOTHING}</td><td>${minuteOf(establishedAt)}</td><td>${minuteOf(commencedAt)}</td>${side}
    <td><button type="button" class="rmk ${line.tone}" data-a="remark" data-v="${a.id}">${line.remark || '\u00a0'}</button></td></tr>`;
};

function head(look, may) {
  const n = recoveryCase(look), { marshalDeg = null, finalDeg = null, brcDeg = null } = look.numbers ?? {}, { minutes } = look.facts.delta.values, at = deckReadyAt(look), inHg = look.picture.weather?.altimeterInHg;
  return html`${headFact('EVENT', nextRecovery(look)?.event ?? DASH, 'Recovery')}<span><i>CASE</i><b class="cs">${n}</b></span>${n === 1 ? headFact('BRC:', deg3(brcDeg), 'Base recovery course') : headFact('FB:', deg3(finalDeg), 'Final bearing')}
    ${factKey('radial', 'RAD:', deg3(marshalDeg), { tip: look.facts.shipNumbers.state === 'BY_HAND' ? 'Marshal radial, set by hand' : 'Marshal radial', off: !may('MRAD').hat, cls: look.facts.shipNumbers.state === 'BY_HAND' ? 'hand' : '' })}
    ${headFact('ALT:', inHg?.toFixed(2) ?? DASH, 'Altimeter')}${headFact('RAMP', at === null ? DASH : hhmm(at), 'The first aircraft is over the ramp')}
    ${factKey('delta', 'DELTA', minutes ?? DASH, { tip: 'Minutes; takes back every time not flown yet', off: !may('DELTA').hat, cls: minutes === null ? '' : 'attn' })}`;
}

export function marshalSlots(look, may) {
  const rows = linesOf(look).map(row(look));
  return { head: head(look, may), lines: html`${rows}${blankLines(LINES - rows.length, COLUMNS.length)}` };
}
