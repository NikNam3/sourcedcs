'use strict';

// A runway chip's popup (STATE-MODEL-PLAN-S3 Task 10): what the runway end and its runway take now from any of this
// session's hats, asked of the server as the chip is clicked. With several fields it is headed by the field and the runway. An answer
// that comes after another chip was clicked opens nothing, so the choices under the pointer are always the last one's.

import { element } from './element.js';
import { flightHats, flightPlaces } from './flight-store.js';
import { askWords } from './flight-ws.js';
import { writersOf } from './head-view.js';
import { closePopup, openPopup } from './popup.js';
import { choiceButton } from './popup-parts.js';
import { runwayName, severalFields, typedRunway } from './runway-names.js';
import { enter } from './strip-actions.js';
import { wordNote } from './word-notes.js';

let _clicked = 0;

/** The words of a place, each with the first hat that may say it: the hats are one controller's. */
async function wordsOf(place) {
  const answers = await Promise.all(writersOf(place.id, flightHats()).map(async hat => ({ hat, answer: await askWords(hat, place.id) })));
  const byText = new Map();
  for (const { hat, answer } of answers) for (const w of answer.parts?.[0].words ?? []) if (!byText.has(w.text)) byText.set(w.text, { hat, placeId: place.id, text: w.text });
  return [...byText.values()];
}

/** @param {object} end @param {object|null} runway @param {HTMLElement} anchor */
export async function openRunwayMenu(end, runway, anchor) {
  const click = ++_clicked;
  const at = anchor.getBoundingClientRect(); // the chip may be drawn anew before the answer
  const words = (await Promise.all([end, runway].filter(Boolean).map(wordsOf))).flat();
  if (click !== _clicked) return;
  const choices = words.map(({ hat, placeId, text }) => choiceButton(wordNote(text), `${typedRunway(end.id)} ${text}`, () => { closePopup(); enter(hat, placeId, text); }));
  const name = element('div', 'strips-nothing', runwayName(end.id));
  openPopup({ getBoundingClientRect: () => at }, [...(severalFields() || !choices.length ? [name] : []), ...choices],
    { stays: () => flightPlaces().some(p => p.id === end.id) });
}
