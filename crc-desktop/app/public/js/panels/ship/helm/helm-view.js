'use strict';

// HELM's slots as markup (helm-model.js says what is in them).

import { html } from '../html.js';
import { alarms, keyButton, reading } from '../parts.js';
import { DASH, across, along, clock, deg3, hhmm, wholeOf } from '../values.js';
import { boxes, compass, speedScale, windRing } from './gauges.js';
import { ENGINE, engineOf, helmAlarms, isByHand, ordersOf, steadyAt, turnNow, turnsAhead } from './helm-model.js';

const TURN = { L: 'LEFT', R: 'RIGHT' };
const TURNS = 6;

export const HELM_FRAME = html`<div class="bridge helm">
  <div class="hrow"><section><h3>STEERING CONTROL</h3><div data-s="set" class="hset"></div></section>
    <section><div class="ship-fit" style="--ratio:320/200"><svg class="hcomp" viewBox="0 0 320 200" data-s="compass"></svg></div></section>
    <section><h3>THROTTLE</h3><div class="thr"><svg class="hspeed" viewBox="0 0 72 252" data-s="speed"></svg><div class="heng" data-s="engine"></div></div><div class="hkt" data-s="knots"></div></section></div>
  <div class="hrow"><section><h3>COURSE AND SPEED</h3><div class="hcmp" data-s="compare"></div></section>
    <section><h3>WIND OVER DECK</h3><div class="hwod"><svg class="hring" viewBox="0 0 176 176" data-s="ring"></svg><div data-s="wind"></div></div></section>
    <section><h3>PLANNED TURNS</h3><div data-s="turns"></div></section></div>
  <div class="alarm" data-s="alarms"></div><div class="said" data-s="said"></div></div>`;

/** The keys of the left and right column; `isAsking`: MANUAL was pressed with the deck in use. */
function controls({ look, want, isAsking, mine }) {
  const isHand = isByHand(look), o = ordersOf(look, want), off = !isHand || !mine.hat, fresh = o.isTyped ? 'new' : '';
  const step = (a, list) => list.map(([text, v]) => keyButton({ a, v, text, off }));
  return {
    set: html`<label>STEERING MODE</label><div class="keys two">
        ${keyButton({ a: 'mode', v: 'PLAN', text: 'TRACK CONTROL', tip: 'She follows the way planned for the windows', on: !isHand && !isAsking, off: !mine.hat || !look.steering })}
        ${keyButton({ a: 'mode', v: 'HAND', text: isAsking ? 'DECK OPEN' : 'MANUAL', tip: mine.reason || 'Course and speed are set here', on: isHand, cls: isAsking ? 'ask' : '', off: !mine.hat || !look.steering })}</div>
      <label>COURSE</label><div class="keys crs">${step('crs', [['-10', -10], ['-1', -1]])}${keyButton({ a: 'crs?', text: deg3(o.courseDeg), tip: 'Type a course', cls: `num ${fresh}`, off })}${step('crs', [['+1', 1], ['+10', 10]])}</div>
      <div class="keys">${keyButton({ a: 'wind', text: 'INTO WIND', tip: 'Course and speed for the best wind over the landing area', off: off || !look.picture.intoWind })}</div>`,
    engine: html`${ENGINE.map(([text, v]) => keyButton({ a: 'eng', v, text, on: engineOf(o.kt) === v, off }))}`,
    knots: html`<label>KNOTS</label><div class="keys crs">${step('kt', [['-1', -1]])}${keyButton({ a: 'kt?', text: wholeOf(o.kt), tip: 'Type a speed', cls: `num ${fresh}`, off })}${step('kt', [['+1', 1]])}</div>`,
  };
}

function compare(look) {
  const { at, overDeck, ordered, maxCrossKt } = look.picture;
  const over = ordered?.overDeck ?? null, isBad = over !== null && over.isRight === false ? 'warn' : '';
  const row = (name, tip, now, then, cls = '') => html`<tr title="${tip}"><th scope="row">${name}</th><td>${now}</td><td class="${cls}">${then}</td></tr>`;
  const steady = steadyAt(look), edge = look.steering?.edgeAt ?? null;
  return html`<table><thead><tr><th></th><th>NOW</th><th>ORDERED</th></tr></thead><tbody>
    ${row('COURSE', 'True', deg3(at?.headingDeg), deg3(ordered?.courseDeg))}${row('SPEED', 'Knots', wholeOf(at?.kt), wholeOf(ordered?.kt))}
    ${row('HEADWIND', `Along the landing area, knots. At least ${look.facts.landingArea.values.minWindKt} for flying`, along(overDeck), along(over), isBad)}
    ${row('CROSSWIND', `Across the landing area, knots. At most ${maxCrossKt ?? DASH} for flying`, across(overDeck), across(over), isBad)}
    ${row('STEADY', 'When the turn is done', '', hhmm(steady))}
    ${row('SEA ROOM', 'Until she leaves her area on this course', '', edge === null ? DASH : clock(edge - look.now), edge !== null && edge - look.now < 15 * 60_000 ? 'warn' : '')}</tbody></table>`;
}

function turns(look) {
  const rows = turnsAhead(look, TURNS);
  return html`<table><thead><tr><th>TIME</th><th>TURN</th><th>CRS</th><th>SPD</th></tr></thead><tbody>${Array.from({ length: TURNS }, (_, i) => {
    const t = rows[i];
    return t ? html`<tr><td>${hhmm(t.fromAt)}</td><td>${TURN[t.turn]}</td><td>${deg3(t.courseDeg)}</td><td>${wholeOf(t.ktAfter)}</td></tr>` : html`<tr><td>\u00a0</td><td></td><td></td><td></td></tr>`;
  })}</tbody></table>`;
}

const windText = (w) => (w ? `${deg3(w.fromDeg)}/${wholeOf(w.kt)}${w.gustKt > 0 ? `G${wholeOf(w.kt + w.gustKt)}` : ''}` : DASH);

export function helmSlots({ look, want, isAsking, mine, deckDeg }) {
  const { at, overDeck, ordered, maxCrossKt, wind } = look.picture;
  return {
    ...controls({ look, want, isAsking, mine }),
    compass: html`${compass(at?.headingDeg ?? null, ordered?.courseDeg ?? null)}${boxes([['HEADING', deg3(at?.headingDeg)], ['SPEED', wholeOf(at?.kt)], ['TURN', TURN[turnNow(look)] ?? DASH]])}`,
    speed: speedScale(at?.kt ?? null, ordered?.kt ?? null),
    compare: compare(look),
    ring: windRing(overDeck, maxCrossKt, deckDeg), wind: reading('TRUE WIND', windText(wind)),
    turns: turns(look),
    alarms: alarms(helmAlarms(look).map(({ text, at: when, until, isRed }) => ({ isRed, text: [text, when && hhmm(when), until && clock(until)].filter(Boolean).join(' ') }))),
  };
}
