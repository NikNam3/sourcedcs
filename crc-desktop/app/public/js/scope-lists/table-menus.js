'use strict';

// The two menus on a flight list's title bar: which columns it shows, and how many rows at most.

import { choiceButton } from '../panels/flight/popup-parts.js';
import { element } from '../panels/flight/element.js';
import { closePopup, openPopup } from '../panels/flight/popup.js';
import { FLIGHT_COLUMNS } from './flight-columns.js';
import { LENGTHS } from './table-state.js';

/** @param {() => string[]} shown the columns shown now @param {(key: string) => void} turn */
export function openColumns(anchor, { columns }, shown, turn) {
  const box = element('div', 'strips-values');
  const draw = () => box.replaceChildren(...columns.slice(1).map(key => {
    const button = choiceButton(FLIGHT_COLUMNS[key].head, shown().includes(key) ? '✓' : ' ', () => { turn(key); draw(); });
    button.title = FLIGHT_COLUMNS[key].title;
    return button;
  }));
  draw();
  openPopup(anchor, [box]);
}

export function openLengths(anchor, length, pick) {
  openPopup(anchor, [element('div', 'strips-values')]).box.firstChild.append(...LENGTHS.map(n =>
    choiceButton(n ? `At most ${n}` : 'All', n === length ? '✓' : '', () => { closePopup(); pick(n); })));
}
