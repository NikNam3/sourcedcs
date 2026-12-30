'use strict';

// The head and the tables of FLIGHT DECK as markup: the launch in its order, catapults, landing area and elevators, parking, hangar, one line of warning. A line
// picks its jet; what can be done stands on the keys (deck-keys.js).

import { html, NOTHING } from '../html.js';
import { headFact, blankLines } from '../board-parts.js';
import { DASH, clock, hhmm } from '../values.js';
import { startOf } from '../airplan/airplan-model.js';
import { comingOf, hangarOf, isSoon, lands, launchLines, launchOf, nameOf, respotBy, spotAt, stuckOf, towsOf } from './deck-model.js';

const MINUTE_MS = 60_000;
const LINES = 9, MANY = 6;
const NAMES = { LAUNCH: 'LAUNCH', RECOVERY: 'RECOVERY', BOTH: 'LAUNCH AND RECOVERY' };
const cell = (value, cls = '', tip = '') => html`<td title="${tip}"><span class="${cls}">${value}</span></td>`;
const row = (name, value, cls = '', tip = '') => html`<tr><th scope="row" title="${tip}">${name}</th>${cell(value, cls)}</tr>`;
const filled = (rows, columns, n = LINES) => html`${rows}${blankLines(n - rows.length, columns)}`;

function respot(look) {
  const { count, minutes } = towsOf(look), by = respotBy(look);
  if (count) return headFact('TOWS', `${count}/${clock(minutes * MINUTE_MS)}`, 'Jets still to be towed, and how long it takes');
  const ahead = by && by.at - look.now, cls = !by || ahead >= 5 * MINUTE_MS ? '' : ahead < 0 ? 'late' : 'soon';
  return html`<span title="${by ? `Begin at the latest; it takes ${by.minutes} minutes` : 'The deck is set for what comes next'}" class="${cls}"><i>RESPOT</i><b>${by ? hhmm(by.at) : DASH}</b></span>`;
}

export function head(look) {
  const w = comingOf(look), next = launchOf(look), start = w && startOf(look, w);
  return html`${w ? html`${headFact(`${NAMES[w.kind]} ${w.event ?? ''}`, hhmm(start))}${headFact('TO GO', w.openedAt !== null ? 'OPEN' : clock(start - look.now))}` : headFact('NEXT', DASH)}
    ${next && next !== w ? headFact(`LAUNCH ${next.event ?? ''}`, hhmm(startOf(look, next)), 'The launch in the list') : NOTHING}${respot(look)}${headFact('TIME', hhmm(look.now))}`;
}

function launchRow(look, pick) {
  const isNear = isSoon(look, launchOf(look), 6);
  return ({ a, no, type, spot, catapult, isGiven, state, offAt, isOff, isAmiss }) => {
    const key = `a:${a.id}`, tone = ['HOLD', 'DOWN'].includes(state) || (isNear && ['PARKED', 'READY'].includes(state)) ? 'ask' : state === 'ON CAT' ? 'ok' : '';
    const cells = html`<td>${no}</td><th scope="row">${a.tag ?? DASH}</th><td>${type}</td><td>${spot}</td>${cell(catapult, isAmiss ? 'ask' : isGiven ? '' : 'm-sug', isGiven ? 'Given' : 'Proposed')}${cell(isOff ? hhmm(offAt) : state || DASH, tone)}`;
    return isOff ? html`<tr class="gone">${cells}</tr>` : html`<tr class="can ${key === pick ? 'live' : ''}" data-a="pick" data-v="${key}" tabindex="0">${cells}</tr>`;
  };
}

const GOES = { GOING_DOWN: 'DOWN', AT_HANGAR: 'HANGAR', GOING_UP: 'UP' };
/** An elevator: where it goes, else who or what keeps it, else free. */
function liftRow(look, no, { state }) {
  const { by, over = [], isShut, isKept } = look.picture.deck.lifts?.[no] ?? { by: [] }, name = `EL ${no}`;
  const names = (all) => all.slice(0, 3).map(side => nameOf(look, side)).join(' ');
  if (state === 'AT_HANGAR' && over.length) return row(name, `${GOES[state]} ${names(over)}`, '', 'It waits below: they are over its opening');
  if (state !== 'AT_DECK') return row(name, GOES[state], '', 'It moves, or waits at the hangar');
  if (by.length) return row(name, names(by), '', 'Not free: they stand on it or over its opening, or are towed to it');
  if (isShut) return row(name, 'LA', '', 'Not free: the landing area is in use');
  if (isKept) return row(name, 'PLAYERS', '', 'Not free: the next player comes to a spot on it');
  return row(name, 'FREE', 'ok', 'Free to lower or raise a jet');
}

function deckRows(look) {
  const { catapults, area } = look.picture.deck, next = comingOf(look), isLaunching = isSoon(look, launchOf(look)), isLanding = lands(next) && isSoon(look, next);
  const catapult = (no) => { const { blocked, by } = catapults[no]; return blocked.length ? row(`CAT ${no}`, 'BLOCKED', isLaunching ? 'ask' : '', blocked.map(name => nameOf(look, name)).join(', ')) : by ? row(`CAT ${no}`, nameOf(look, by)) : row(`CAT ${no}`, 'CLEAR', 'ok'); };
  const isAboard = (name) => look.aircraft.some(a => (a.side === name || a.id === name) && a.facts.recovery.state === 'ABOARD'), isFoul = isLanding && area.some(side => !isAboard(side));
  return [...Object.keys(catapults).map(catapult), row('LA', area.length ? area.slice(0, 3).map(name => nameOf(look, name)).join(' ') : 'CLEAR', area.length ? (isFoul ? (next.openedAt !== null ? 'attn' : 'ask') : '') : 'ok', 'Landing area'),
    ...Object.entries(look.facts.deckJets.values.lifts).map(([no, lift]) => liftRow(look, no, lift))];
}

function parkingRows(look) {
  const { next, landing } = look.picture.deck;
  return [row('FA18', next.FA18 ?? 'NONE', next.FA18 === null ? 'ask' : 'ok', 'DCS puts the next Hornet on this spot'), row('F14', next.F14 ?? 'NONE', '', 'DCS puts the next Tomcat on this spot'),
    row('LDG', landing ? spotAt(look, landing) || 'ISL' : 'NONE', '', 'The next jet that lands parks here; ISL: beside the island')];
}

const hangarRow = (pick) => (j) => html`<tr class="can ${j.key === pick ? 'live' : ''}" data-a="pick" data-v="${j.key}" tabindex="0"><td>${j.side}</td><td>${j.type}${j.mark ? html` <span class="${j.mark === 'DOWN' ? 'cs' : 'ok'}">${j.mark}</span>` : NOTHING}</td></tr>`;

function warning(look) {
  const [stuck] = stuckOf(look);
  if (stuck) return `NO WAY ${stuck.side}${stuck.by.length ? `: ${stuck.by.join(' ')}` : ''}`;
  const { inWay, troubled } = look.picture.deck, isNear = isSoon(look, comingOf(look));
  if (troubled.length) return `NOT DONE: ${troubled.map(t => `${t.work} ${t.side}`).join(', ')}`; // broken off again and again
  return isNear && inWay.length ? `TAXI ROUTE ${inWay.length > MANY ? `${inWay.length} JETS` : inWay.join(' ')}` : '';
}

export function tables(look, pick) {
  if (!look.picture.deck) return { head: head(look), launch: filled([], 6), deck: filled([], 2), parking: filled([], 2), hangar: filled([], 2), alarm: html`<tr>${cell('')}</tr>` };
  const text = warning(look), below = hangarOf(look);
  return { head: head(look), launch: filled(launchLines(look).slice(-LINES).map(launchRow(look, pick)), 6), deck: filled(deckRows(look), 2), parking: filled(parkingRows(look), 2),
    hangar: filled(below.map(hangarRow(pick)), 2), alarm: html`<tr>${cell(text, text ? 'ask' : '')}</tr>` };
}
