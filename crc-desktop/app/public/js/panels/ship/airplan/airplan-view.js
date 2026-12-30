'use strict';

// AIR PLAN's slots as markup: the deck now, the strip of the next hours, the line of one window, the alarms.

import { html, NOTHING } from '../html.js';
import { alarms, keyButton, reading } from '../parts.js';
import { DASH, across, along, clock, deg3, hhmm } from '../values.js';
import { fixed } from '../dial.js';
import { endOf, isRunning } from '../ship-reads.js';
import { CHART_MINUTES, LANDS, NAMES, chartOf, isSettling, legOf, nextEvent, planAlarms, startOf } from './airplan-model.js';

export const PLAN_FRAME = html`<div class="bridge airplan">
  <div class="ahead" data-s="deck"></div><div class="ship-fit top" style="--ratio:860/94"><svg class="aplot" viewBox="0 0 860 94" data-s="chart"></svg></div><div class="awin" data-s="line"></div>
  <div class="alarm" data-s="alarms"></div><div class="said" data-s="said"></div></div>`;

const WIDE = 860, TOP = 20, HIGH = 38, EDGE = 0.5; // half a line: the outline stays whole
const x = (minutes) => minutes * WIDE / CHART_MINUTES;

function deck(look, { may }) {
  const { running } = look, { overDeck, motion } = look.picture, win = may('WIN');
  const asap = (kind, text) => keyButton({ a: 'now', v: kind, text, tip: 'As soon as the ship can', off: !win.hat || look.windows.some(w => w.openedAt !== null && w.kind === kind) });
  return html`<h3>FLIGHT DECK</h3><b class="${running ? 'open' : ''}">${running ? (running.kind === 'BOTH' ? 'LAUNCH AND RECOVERY' : running.kind) : 'CLOSED'}</b>
    <i title="Wind over the landing area: along, across">WIND</i><b class="${running && motion?.isWindAlarm ? 'warn' : ''}">${along(overDeck)} ${across(overDeck)}</b><span></span>
    <i title="As soon as the ship can">ASAP</i><div class="keys">${asap('LAUNCH', 'LAUNCH')}${asap('RECOVERY', 'RECOVER')}${asap('BOTH', 'BOTH')}</div>
    <div class="keys">${keyButton({ a: 'add', text: 'ADD EVENT', tip: win.reason || 'A launch and its recovery', off: !win.hat || nextEvent(look).length === 0 })}</div>`;
}

/** One that began before the strip does, or ends after it, is cut off at its edge. */
function windowBox(w) {
  const left = Math.max(EDGE, x(w.at)), wide = Math.max(0, Math.min(WIDE - EDGE, x(w.at + w.minutes)) - left), nowX = x(15);
  const textX = w.isRunning ? (left + wide - nowX > 24 ? nowX + 6 : left + 5) : left + 5;
  const cls = ['wn', w.isRunning && 'op', w.isBad && 'bad', w.isPicked && 'pk', w.isGone && 'gone', w.isNew && 'wait'].filter(Boolean).join(' ');
  return html`<g class="${cls}" data-k="${w.id}"><rect class="bx" x="${fixed(left)}" y="${TOP}" width="${fixed(wide)}" height="${HIGH}"/>
    <text class="nr" x="${fixed(textX)}" y="${TOP + 16}">${w.label}</text>${wide > 33 && !w.isRunning ? html`<text x="${fixed(textX)}" y="${TOP + 31}">${w.text}</text>` : NOTHING}
    <rect class="ed" data-edge="1" x="${fixed(x(w.at + w.minutes) - 7)}" y="${TOP}" width="9" height="${HIGH}"/></g>`;
}

/** The ship under the windows: her courses, magnetic, and a block for each turn. */
function wayPart({ from, to, isTurn, courseDeg }) {
  if (isTurn) return html`<rect class="tu" x="${fixed(x(from))}" y="82" width="${fixed(Math.max(2, x(to - from)))}" height="8"/>`;
  return html`<path class="go" d="M${fixed(x(from))} 86H${fixed(x(to))}"/>${x(to - from) > 27 ? html`<text class="cr" x="${fixed(x((from + to) / 2))}" y="80" text-anchor="middle">${deg3(courseDeg)}</text>` : NOTHING}`;
}

export function chart(look, picks) {
  const c = chartOf(look, picks);
  return html`${c.hours.map(h => html`<path class="tk" d="M${fixed(x(h.at))} 17V92"/>${x(h.at) < WIDE - 60 ? html`<text class="hr" x="${fixed(x(h.at) + 4)}" y="12">${h.text}</text>` : NOTHING}`)}
    ${c.sunset === null ? NOTHING : html`<path class="ss" d="M${fixed(x(c.sunset))} 17V74"/><text class="sst" x="${fixed(x(c.sunset) + 4)}" y="72">SUNSET</text>`}
    ${c.way.map(wayPart)}${c.windows.map(windowBox)}
    ${c.ghost ? html`<g class="gh"><rect x="${fixed(x(c.ghost.at))}" y="${TOP}" width="${fixed(x(c.ghost.minutes))}" height="${HIGH}"/><text x="${fixed(x(c.ghost.at) + 5)}" y="${TOP + 23}">${c.ghost.text}</text></g>` : NOTHING}
    ${c.beyond ? html`<text class="hr" x="${WIDE}" y="12" text-anchor="end">+${c.beyond}</text>` : NOTHING}<path class="nw" d="M${fixed(x(c.now))} 17V92"/>`;
}

/** A window opens once the ship is steady on its course: until then it is late, and the ship's motion says why. */
function timeLeft(look, w, start) {
  if (isRunning(w)) return reading('TIME LEFT', clock(endOf(w) - look.now));
  if (start > look.now) return reading('TIME TO GO', clock(start - look.now));
  return reading('LATE', `${clock(look.now - start)} ${look.picture.motion?.state ?? ''}`.trim(), { cls: 'warn', tip: 'It opens once the ship is steady on its course' });
}

function line(look, w, { may, isAsking, asked }) {
  if (!w) return NOTHING;
  const isOn = isRunning(w), leg = legOf(look, w), over = look.picture.windows[w.id] ?? null, start = startOf(look, w), isFixed = isOn || w.state === 'LOCKED';
  const can = (word) => may(word).hat !== null, change = can('CHG'), end = isOn ? may('CLOSE') : may('X WIN');
  const isWaiting = isSettling(look, w) || asked?.id === w.id;
  const field = (name, a, text, off, cls = '') => html`<div class="rd"><i>${name}</i>${keyButton({ a, text, off, cls })}</div>`;
  const most = look.tankers?.tankers.length ?? 0;
  const tankers = LANDS.includes(w.kind) && most > 0
    ? html`<div class="rd"><i title="Recovery tankers">TANKERS</i><div class="keys">${Array.from({ length: most + 1 }, (_, n) => keyButton({ a: 'tk', v: n, text: n, on: w.tankers === n, off: !change }))}</div></div>` : NOTHING;
  return html`<h3>${NAMES[w.kind]} ${w.label}</h3>${field('START', 'at', hhmm(asked?.id === w.id ? asked.at : start), isOn || !change, isWaiting ? 'wait' : '')}${field('MIN', 'len', asked?.id === w.id ? asked.minutes : w.minutes, !change || w.state === 'CLOSING')}
    ${reading('END', hhmm(endOf({ ...w, startAt: start })))}${tankers}${reading(isFixed ? 'BRC' : 'EBRC', deg3(leg?.brcDeg), { tip: isFixed ? 'Fixed' : 'Expected, may still change' })}
    ${reading('WIND', over ? `${along(over)} ${across(over)}` : DASH, { cls: over?.isRight === false ? 'warn' : '', tip: 'Over the landing area: along, across' })}
    ${timeLeft(look, w, start)}<span></span>
    <div class="keys">${keyButton({ a: 'x', text: isAsking ?? (isOn ? 'CLOSE' : 'REMOVE'), cls: isAsking ? 'ask' : '', off: end.hat === null || w.state === 'CLOSING', tip: end.reason })}</div>`;
}

export const planSlots = ({ look, shown, picks, may, asking }) => ({
  deck: deck(look, { may }), chart: chart(look, picks), line: line(look, shown, { may, isAsking: asking, asked: picks.asked }),
  alarms: alarms(planAlarms(look)),
});
