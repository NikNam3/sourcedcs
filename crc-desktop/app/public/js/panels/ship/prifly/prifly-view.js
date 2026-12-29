'use strict';

// PRIFLY's slots as markup: the wind display (wind-envelope.js), the lamps of the next aircraft, the push buttons.

import { html } from '../html.js';
import { keyButton } from '../parts.js';
import { DASH, clock, hhmm, shortType } from '../values.js';
import { endOf } from '../ship-reads.js';
import { NAMES } from '../airplan/airplan-model.js';
import { windDisplay } from './wind-envelope.js';
import { CASES, READY_NAME, TYPES, deckOf, deckReadyAt, isTurnNear, launchCase, launchable, nextDown, nextRecovery, recoveryCase, turnAt } from './prifly-model.js';

export const PRIFLY_FRAME = html`<div class="twr prifly"><div class="pw"><div class="ship-fit" style="--ratio:400/440"><svg class="pwind" viewBox="0 0 400 440" data-s="wind"></svg></div><div class="pbar pleast" data-s="least"></div></div>
  <div class="pbar prows" data-s="keys"></div><div class="said" data-s="said"></div></div>`;

const group = (name, content, tip = '', cls = '') => html`<div class="grp ${cls}" title="${tip}"><i>${name}</i><div>${content}</div></div>`;
/** One row for each thing the Air Boss works at. */
const row = (name, content, tip = '') => html`<div class="prow" title="${tip}"><h3>${name}</h3>${content}</div>`;
const LIGHTS = [['OFF', ''], ['NAV', 'Navigation lights only'], ['LAUNCH', ''], ['RECOVERY', ''], ['AUTO', 'By the hour and what the ship does']];

function wind(look) {
  const { running, picture } = look, { overDeck, at } = picture;
  return windDisplay({ over: overDeck, isWrong: Boolean(running && overDeck && !overDeck.isRight), least: look.facts.landingArea.values.minWindKt, most: picture.maxCrossKt, deckDeg: picture.deckDeg,
    heading: at?.magneticDeg, brc: look.numbers?.brcDeg, turn: hhmm(turnAt(look)), isTurnNear: isTurnNear(look) });
}

/** The gear and the lens are set for the next one once the landing area is ready: dark before, as in the air officer's station. */
function next(look) {
  const type = deckOf(look).isGreen ? shortType(nextDown(look)?.type) : null;
  return row('NEXT', html`<div class="pnext">${TYPES.map(t => html`<span class="${t === type ? 'on' : ''}">${t}</span>`)}</div>`, 'Arresting gear and lens are set for this type');
}

/** Lit while some launch and no other may: there is nothing left for it to do, so it takes no press; one catapult is secured by its own key. */
function launchAll(look, may) {
  const left = launchable(look), isAll = left.length === 0 && look.catapults.some(c => c.state === 'LAUNCHING');
  return keyButton({ a: 'launchall', text: 'LAUNCH', on: isAll, off: !left.some(c => may('LCH', c.id).hat), cls: 'all', tip: isAll ? 'Every catapult that may launch does' : 'Every catapult that may launch now' });
}

/** The window that runs, and when it ends: the time and what is left. */
function event({ running, now }) {
  const ends = running && endOf(running);
  return html`${group('EVENT', html`<span class="read">${running?.label ?? DASH}</span>`, running ? NAMES[running.kind] : '')}
    ${group('ENDS', html`<span class="read">${hhmm(ends)}${running ? html` <b>${clock(ends - now)}</b>` : ''}</span>`, 'When it ends, and the time left')}`;
}

function keys(look, { may, sure }) {
  const { isGreen, isFoul } = deckOf(look), { running } = look;
  const deck = may('RDY'), cases = may('CASE'), delta = may('DELTA'), close = may('CLOSE'), ready = nextRecovery(look), readyAt = deckReadyAt(look), n = recoveryCase(look);
  const caseKeys = (a, now, ai = null) => CASES.map(([v, text]) => keyButton({ a, v, text, on: now === v, off: !cases.hat, ...(ai === v && { cls: 'ai', tip: 'AI aircraft fly this one' }) }));
  const lamp = (v, on, tip) => keyButton({ a: 'beacon', v, text: '', tip: deck.reason || tip, on, off: !deck.hat, cls: `lamp ${v}` });
  const end = group('', keyButton({ a: 'close', text: sure ?? 'CLOSE', off: !close.hat || !running || running.state === 'CLOSING', cls: sure ? 'wide ask' : 'wide' }), 'Ends it now and gives the ship back to the bridge', 'end');
  const lights = may('LIGHTS'), isSet = look.facts.deckLights?.state;
  return html`${row('WINDOW', html`${event(look)}${end}`)}
    ${row('LAUNCH', html`${group('CASE', caseKeys('launch', launchCase(look)))}
      ${group('CATAPULTS', html`${launchAll(look, may)}${look.catapults.map(c => keyButton({ a: 'cat', v: c.id, text: c.no, on: c.state === 'LAUNCHING', off: !may('LCH', c.id).hat, tip: c.state }))}`)}`)}
    ${row('RECOVERY', html`${group('CASE', caseKeys('recovery', n, look.picture.aiCase))}${group('BEACON', html`${lamp('r', !isGreen, 'Nobody lands')}${lamp('g', isGreen, 'Jets may land')}`)}
      ${group('DECK', html`<span class="stat ${isFoul ? 'r' : isGreen ? 'g' : ''}">${isFoul ? 'FOUL' : isGreen ? 'CLEAR' : ''}</span>`, 'The light at the landing area: foul by itself while a jet is in it')}
      ${group(READY_NAME[n], keyButton({ a: 'ready', text: hhmm(readyAt), off: !ready || ready.openedAt !== null || !close.hat }), 'The deck is ready for the first jet')}
      ${group('DELTA', keyButton({ a: 'delta', text: look.facts.delta.values.minutes ?? DASH, off: !delta.hat, cls: look.facts.delta.values.minutes ? 'ask' : '' }), 'Minutes')}`)}
    ${next(look)}
    ${row('LIGHTS', html`<div class="plights">${LIGHTS.map(([v, tip]) => keyButton({ a: 'lights', v, text: v, tip, on: isSet === v, off: !lights.hat || isSet === v }))}</div>`)}`;
}

const least = (look, may) => group('MIN WIND', keyButton({ a: 'least', text: look.facts.landingArea.values.minWindKt, off: !may('MINWIND').hat }), 'Knots down the landing area, asked of the bridge');

export const priflySlots = ({ look, may, sure }) => ({ wind: wind(look), least: least(look, may), keys: keys(look, { may, sure }) });
