'use strict';

// Around the plot of FINAL, as on the SPN-46 console: the needles in their box, the headings as numbers, the lamps for the deck.

import { html, NOTHING } from '../html.js';
import { fixed } from '../dial.js';
import { DASH, deg3, shortType } from '../values.js';
import { words } from './final-plot.js';

const X = 755, Y = 444, W = 78, H = 74, FULL = { el: 1.5, az: 2 };
const LAMPS = [['READY', 'g'], ['FOUL', 'r'], ['LAUNCH', ''], ['CLOSED', ''], ['TURN', '']];
const part = (v, full, half) => Math.max(-1, Math.min(1, v / full)) * (half - 3);

/** The marker in the middle is the jet, the lines are the glidepath and the final bearing. */
const needles = (jet) => html`<path class="ln" d="M${X - W} ${Y - H}h${2 * W}v${2 * H}h${-2 * W}Z"/><path class="fpm" d="M${X - 15} ${Y}h9M${X + 6} ${Y}h9M${X} ${Y - 6}v-6"/><circle class="fpm" cx="${X}" cy="${Y}" r="6"/>
  ${jet ? html`<path class="nd ${jet.isHigh ? 'rd' : ''}" d="M${X - W} ${fixed(Y + part(jet.elDeg, FULL.el, H))}h${2 * W}"/><path class="nd ${jet.isWide ? 'rd' : ''}" d="M${fixed(X - part(jet.deg, FULL.az, W))} ${Y - H}v${2 * H}"/>` : NOTHING}`;

const value = (y, name, text) => html`${words(X - W, y, name, 'sc')}${words(X + W, y, text, 'vl', 'end')}`;

export const side = (jet, headings, lit) => html`${jet ? html`${words(44, 22, jet.side, 'vl')}${words(92, 22, shortType(jet.type), 'sc')}` : NOTHING}
  ${value(290, 'HDG', headings ? deg3(headings.now) : DASH)}${value(322, 'HOLD', headings ? deg3(headings.hold) : DASH)}${needles(jet)}
  ${LAMPS.map(([name, tone], i) => html`<g class="lampbox ${name === lit ? `on ${tone}` : ''}"><rect x="${44 + i * 82}" y="594" width="74" height="26"/>${words(81 + i * 82, 611, name, '', 'middle')}</g>`)}`;
