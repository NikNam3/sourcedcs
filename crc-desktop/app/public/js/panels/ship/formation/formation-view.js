'use strict';

// FORMATION's slots as markup: the board (board.js), the formations, the ships, the one picked.

import { html, NOTHING } from '../html.js';
import { alarms, keyButton } from '../parts.js';
import { DASH, clock, deg3, hhmm } from '../values.js';
import { boardOf } from './board.js';
import { formationAlarms, formationsOf, problemsOf, rowsOf } from './formation-model.js';

export const FORMATION_FRAME = html`<div class="bridge formation"><div class="fcols"><div class="ship-fit" style="--ratio:1"><svg class="fboard" viewBox="0 0 600 600" data-s="board"></svg></div>
  <div class="fside"><section data-s="form"></section><section class="flist" data-s="list"></section><section class="fone" data-s="one"></section></div></div>
  <div class="alarm" data-s="alarms"></div><div class="said" data-s="said"></div></div>`;

const MINUTE_MS = 60_000;
const IN = 'IN', LOST = 'LOST';

function statusOf(r) {
  if (r.state === null) return [DASH, ''];
  if (r.state === LOST) return [LOST, 'red'];
  return r.isAway ? [r.minutes === null ? DASH : clock(r.minutes * MINUTE_MS), 'yel'] : [IN, ''];
}

function form(look, { may, hasDrafts }) {
  const { fixed, saved, name, isOwn } = formationsOf(look), can = may('FORM'), save = may('SAVE');
  return html`<h3>FORMATION</h3><div class="keys two">${fixed.map(n => keyButton({ a: 'form', v: n, text: n, on: n === name, off: !can.hat, tip: can.reason }))}</div>
    <div class="keys own">${keyButton({ a: 'saved', text: `${isOwn ? name : 'SAVED'} \u25be`, on: isOwn, off: !can.hat || !saved.length })}
      ${keyButton({ a: 'save', text: 'SAVE', tip: save.reason || 'Keeps the stations under a name', off: !save.hat || hasDrafts || !look.steering })}${keyButton({ a: 'drop', text: 'DELETE', off: !save.hat || !isOwn })}</div>`;
}

const list = (rows, picked) => html`<table><thead><tr><th>SHIP</th><th title="Ordered station from the carrier, true">STATION</th><th title="Distance from it, NM">OFF</th><th title="Until it is there">TIME</th></tr></thead><tbody>${rows.map((r) => {
  const [text, cls] = statusOf(r);
  return html`<tr data-a="pick" data-v="${r.id}" class="${[picked === r.id && 'pk', r.isMoved && 'mv'].filter(Boolean).join(' ')}"><th scope="row">${r.id}</th>
    <td>${r.station ? `${deg3(r.station.bearingDeg)} ${r.station.nm.toFixed(1)}` : DASH}</td><td>${r.isAway && r.offNm !== null ? r.offNm.toFixed(1) : DASH}</td>
    <td><u class="${cls}">${text}</u>${r.isGuard ? html`<em title="Plane guard">PG</em>` : NOTHING}</td></tr>`;
})}</tbody></table>`;

function one(r, { may, problem, hasDrafts, isWrong }) {
  const can = may('STN'), isOff = !may('GUARD').hat;
  const value = (name, a, text) => html`<div class="rd"><i>${name}</i>${keyButton({ a, text, tip: can.reason, off: !can.hat || !r.station })}</div>`;
  const ship = r ? html`<h3>${r.id}</h3><div class="rds">${value('BEARING', 'b?', r.station ? deg3(r.station.bearingDeg) : DASH)}${value('RANGE', 'r?', r.station ? r.station.nm.toFixed(1) : DASH)}
      <div class="rd"><i>PLANE GUARD</i><div class="keys">${[['OFF', false], ['ON', true]].map(([text, on]) => keyButton({ a: 'guard', v: text, text, on: r.isGuard === on, off: isOff }))}</div></div></div>
      <p>${problem ? html`<span class="red">${problem}</span>` : NOTHING}</p>` : html`<h3>SHIP</h3><p class="none">NONE SELECTED</p>`;
  return html`${ship}<div class="keys two">${keyButton({ a: 'cancel', text: 'CANCEL', off: !hasDrafts })}${keyButton({ a: 'accept', text: 'ACCEPT', cls: hasDrafts && !isWrong ? 'go' : '', off: !hasDrafts || isWrong })}</div>`;
}

export function formationSlots({ look, drafts, picked, may }) {
  const rows = rowsOf(look, drafts), problems = problemsOf(look, drafts), [first] = Object.values(problems), hasDrafts = Object.keys(drafts).length > 0;
  return {
    board: boardOf(look, rows, { picked, problems }), form: form(look, { may, hasDrafts }), list: list(rows, picked),
    one: one(rows.find(r => r.id === picked) ?? null, { may, problem: problems[picked] ?? first ?? '', hasDrafts, isWrong: Boolean(first) }),
    alarms: alarms(formationAlarms(look, rows).map(({ text, at, isRed }) => ({ isRed, text: at ? `${text} ${hhmm(at)}` : text }))),
  };
}
