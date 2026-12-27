'use strict';

// The parts the ship's panels are put together from, as markup. A key carries `data-a` (what it does) and `data-v` (with what); the panel's
// `act` gets both (ship-panel.js).

import { html } from './html.js';

/**
 * @param {{ a: string, v?: string|number, text: string|number, tip?: string, on?: boolean, off?: boolean, cls?: string }} k  `off`: it cannot be pressed
 */
export const keyButton = ({ a, v = '', text, tip = '', on = false, off = false, cls = '' }) =>
  html`<button type="button" data-a="${a}" data-v="${v}" title="${tip}" class="${[on ? 'on' : '', cls].filter(Boolean).join(' ')}"${off ? html` disabled` : ''}>${text}</button>`;

/** A reading: its name and its value. */
export const reading = (name, value, { tip = '', cls = '' } = {}) => html`<div class="rd" title="${tip}"><i>${name}</i><b class="${cls}">${value}</b></div>`;

/** @param {{ text: string, isRed?: boolean, v?: string }[]} list `v`: pressing it picks that */
export const alarms = (list) => html`<h3>ALARM SUMMARY</h3><div>${list.map(({ text, isRed, v }) => {
  const cls = isRed ? 'red' : 'yel';
  return v ? keyButton({ a: 'pick', v, text, cls }) : html`<span class="${cls}">${text}</span>`;
})}</div>`;
