'use strict';

// A runway chip's popup (STATE-MODEL-PLAN-S3 Task 10): what the runway end and its runway take now from any of this
// session's hats, asked of the server as the chip is clicked.

import { element } from './element.js';
import { flightHats } from './flight-store.js';
import { askWords } from './flight-ws.js';
import { writersOf } from './head-view.js';
import { closePopup, openPopup } from './popup.js';
import { choiceButton } from './popup-parts.js';
import { enter } from './strip-actions.js';
import { wordNote } from './word-notes.js';

/** The words of a place, each with the first hat that may say it: the hats are one controller's. */
async function wordsOf(place) {
  const answers = await Promise.all(writersOf(place.id, flightHats()).map(async hat => ({ hat, answer: await askWords(hat, place.id) })));
  const byText = new Map();
  for (const { hat, answer } of answers) for (const w of answer.parts?.[0].words ?? []) if (!byText.has(w.text)) byText.set(w.text, { hat, placeId: place.id, text: w.text });
  return [...byText.values()];
}

/** @param {object} end @param {object|null} runway @param {string} name the chip's @param {HTMLElement} anchor */
export async function openRunwayMenu(end, runway, name, anchor) {
  const words = (await Promise.all([end, runway].filter(Boolean).map(wordsOf))).flat();
  const choices = words.map(({ hat, placeId, text }) => choiceButton(wordNote(text), `${name} ${text}`, () => { closePopup(); enter(hat, placeId, text); }));
  openPopup(anchor, choices.length ? choices : [element('div', 'strips-nothing', name)]);
}
