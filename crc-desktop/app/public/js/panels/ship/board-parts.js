'use strict';

// What the written boards of CATCC share: their heading, the minute of a time, blank lines, and reading what was typed.

import { html } from './html.js';
import { keyButton } from './parts.js';
import { DASH, hhmm } from './values.js';

export const headFact = (name, value, tip = '') => html`<span title="${tip}"><i>${name}</i><b>${value}</b></span>`;
export const factKey = (a, name, value, { tip = '', off = false, cls = '' } = {}) => html`<button type="button" data-a="${a}" data-v="" title="${tip}"${off ? html` disabled` : ''}><i>${name}</i><b class="${cls}">${value}</b></button>`;
/** A value in a line that is pressed to be given. */
export const cellKey = (a, id, text, { cls = '', tip = '' } = {}) => keyButton({ a, v: id, text: text === '' ? DASH : text, tip, cls });
export const minuteOf = (ms) => (ms === null || ms === undefined ? '' : hhmm(ms).slice(2, 4));
export const blankLines = (n, columns) => Array.from({ length: Math.max(0, n) }, () => html`<tr>${Array.from({ length: columns }, () => html`<td></td>`)}</tr>`);

/** Who gets the jet, from the word that gives it. */
export const receiverName = (word) => word.replace(/^FC /, '').replaceAll('_', ' ');

/** Two digits: the next such minute; four: a time of the day; the server reads them so. */
export const readMinute = (t) => (/^(([01]\d|2[0-3])?[0-5]\d)$/.test(t) ? t : null);
export const readFuel = (t) => (/^\d{1,2}(\.\d)?$/.test(t) ? t : null);
/** As readFuel, and nothing typed: not said. */
export const readFuelOrNone = (t) => (t === '' ? '' : readFuel(t));
export const readRadial = (t) => (/^\d{1,3}$/.test(t) && Number(t) >= 1 && Number(t) <= 360 ? t.padStart(3, '0') : null);
/** Thousands of feet, one decimal, as the altitude the strips take: hundreds of feet in three digits. */
export const readAngels = (t) => (/^\d{1,2}(\.\d)?$/.test(t) && Number(t) > 0 ? String(Math.round(Number(t) * 10)).padStart(3, '0') : null);
export const angels = (hundreds) => (hundreds === null || hundreds === undefined ? '' : String(hundreds / 10));
