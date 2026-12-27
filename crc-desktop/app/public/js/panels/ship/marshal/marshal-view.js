'use strict';

// MARSHAL as markup: the marshal status board of the carrier's control room, column for column (Naval Postgraduate School thesis, Jensen and
// Spegele, 1988, appendix A), in the look of the ISIS screens that replaced the boards. Dotted: what comes next, one
// press says it (docs/superpowers/specs/2026-12-27-recovery-clicks-design.md).

import { html, NOTHING } from '../html.js';
import { DASH, deg3, fuel, hhmm } from '../values.js';
import { blankLines, cellKey, headFact, factKey, angels, minuteOf, receiverName } from '../board-parts.js';
import { deckReadyAt, nextRecovery, recoveryCase } from '../prifly/prifly-model.js';
import { linesOf } from './marshal-model.js';

const LINES = 20;
const COLUMNS = [[58, 'SIDE', 'Side number'], [98, 'ST/TM', 'Fuel state, thousands of pounds, and when it was said'], [54, 'RAD', 'Marshal radial'], [54, 'DME', ''], [52, 'ANG', 'Angels'], [96, 'EAT', 'Expected approach time; by eye, who gets it'],
  [46, 'APP', 'Approach A or B'], [72, 'HD/TM', 'Established since'], [90, 'COM/TM', 'Commenced at'], [58, 'SIDE', 'Side number'], [0, 'RMK', '']];

export const MARSHAL_FRAME = html`<div class="twr isis marshal"><div class="bhead" data-s="head"></div><div class="lines"><table><colgroup>${COLUMNS.map(([w]) => (w ? html`<col style="width:${w}px">` : html`<col>`))}</colgroup>
  <thead><tr>${COLUMNS.map(([, name, tip]) => html`<th title="${tip}"${name === 'EAT' ? html` data-s="to"` : NOTHING}>${name}</th>`)}</tr></thead><tbody data-s="lines"></tbody></table></div><div class="said" data-s="said"></div></div>`;

const cell = (a, line, text, more) => cellKey(a, line.a.id, text, more);

const GIVE = 'Give its angels, time and approach as proposed';
const sug = (a, line, text, tip) => cell(a, line, text, { cls: 'm-sug', tip });

/** Who gets it next, dotted; plain once it is offered and they do not have it. */
const receiver = (line, text = receiverName(line.next.word)) => (line.next.isAsked ? html`<small title="Offered: they do not have it yet">${text}</small>` : sug('next', line, text, `Give it to ${receiverName(line.next.word)}`));
const isHandedOn = ({ next, a }) => next !== null && next.on !== a.id;

function level(line, canGive) {
  if (!line.isWaiting) return html`${angels(line.level)}`;
  return html`${cell('ang', line, angels(line.level))}${canGive && line.angels !== null ? sug('give', line, angels(line.angels), GIVE) : NOTHING}`;
}

/** The approach time; by eye there is none and it is who gets the jet. */
function approachTime(line, byCase, canGive) {
  if (line.isWaiting && isHandedOn(line) && !(canGive && line.angels !== null)) return receiver(line);
  if (byCase === 1) return NOTHING;
  if (!line.isWaiting) return html`${minuteOf(line.approachAt)}`;
  const given = line.approachAt === null ? NOTHING : cell('eat', line, minuteOf(line.approachAt), { cls: line.isTimeOff ? 'attn' : '', tip: line.isTimeOff ? 'In no recovery' : hhmm(line.approachAt) });
  if (line.proposedAt !== null && canGive) return html`${given}${sug('give', line, minuteOf(line.proposedAt), GIVE)}`;
  return line.approachAt === null ? cell('eat', line, '') : given;
}

function approach(line, byCase, canGive) {
  const { approach: its } = line.a.facts.recovery.values;
  if (byCase === 1) return NOTHING;
  if (line.isDown && isHandedOn(line)) return receiver(line, `\u25b8 ${its}`);
  if (line.approach !== null && canGive) return sug('give', line, line.approach, GIVE);
  return line.approachAt === null ? NOTHING : cell('app', line, its ?? '');
}

/** When its pilot said it, or dotted until he does. */
const report = (line, word, at, text) => (at === null && line.next?.word === word ? sug('next', line, text, 'Press when the pilot says so') : html`${minuteOf(at)}`);

const row = (look, may) => (line) => {
  const { a } = line, { fuelLb, fuelAt, establishedAt, commencedAt } = a.facts.recovery.values, byCase = recoveryCase(look), canGive = Boolean(may('EAT', a.id).hat);
  const name = (key, cls = '') => html`<th scope="row"><button type="button" class="${cls}" data-a="${key}" data-v="${a.id}" title="${a.flight?.callsign ?? ''}">${a.tag ?? DASH}</button></th>`;
  const state = line.isOffered ? NOTHING : line.isToCheckIn ? sug('checkin', line, 'FUEL', 'Press when it checks in') : html`${cell('fuel', line, fuel(fuelLb))}${fuelAt === null ? NOTHING : html`<i>/</i>${minuteOf(fuelAt)}`}`;
  return html`<tr class="${line.isGone ? 'gone' : ''}">${line.isOffered ? name('take', 'm-sug') : name('tell')}<td>${state}</td>
    <td>${line.dme === null ? '' : deg3(look.numbers?.marshalDeg)}</td><td>${line.dme ?? ''}</td><td>${level(line, canGive)}</td><td>${approachTime(line, byCase, canGive)}</td>
    <td>${approach(line, byCase, canGive)}</td><td>${report(line, 'ESTB', establishedAt, 'EST')}</td><td>${report(line, 'COMM', commencedAt, 'COM')}</td>${name('tell')}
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
  const rows = linesOf(look).map(row(look, may));
  return { head: head(look, may), to: html`${recoveryCase(look) === 1 ? 'TO' : 'EAT'}`, lines: html`${rows}${blankLines(LINES - rows.length, COLUMNS.length)}` };
}
