'use strict';

// What can be told one aircraft at the ship, from its row or its symbol: the words valid now, asked of the server for every Position of this
// session (flight-suggest) and named as they are said there. The words are sent as the strips' are.
//   openAircraftMenu(anchor, aircraft, names, order)     names: [[word, label, tooltip?]] in the order they are offered; of an open word (`EVT `)
//                                                        the label is a field for its value
//   TOWER_WORDS   what the Air Boss tells (CV NATOPS 4.1.3, 6.2, 6.5.4, 6.8)

import { flightHats } from '../flight/flight-store.js';
import { askWords } from '../flight/flight-ws.js';
import { askValue } from './ask-value.js';

export const TOWER_WORDS = Object.freeze([['HOLD', 'HOLD', 'The others launch first'], ['X HOLD', 'RELEASE'], ['ZONE', 'CLEAR ZONE'], ['COMM', 'CHARLIE'], ['SPIN', 'SPIN'], ['WO', 'WAVE OFF'],
  ['HOOKUP', 'HOOK UP', 'Touch and goes'], ['HOOKDN', 'HOOK DOWN'], ['AGAIN', 'LAUNCH AGAIN'], ['X AGAIN', 'STAYS ABOARD'], ['BINGO', 'BINGO'], ['MAYDAY', 'EMERGENCY'], ['X MAYDAY', 'EMERGENCY OVER']]);

/** @returns {Promise<{ text, subjectId, hat, isOpen }[]>} the ones of `words` that somebody here may say now, each once */
export async function wordsNow(subjectIds, words) {
  const asked = subjectIds.flatMap(subjectId => flightHats().map(hat => ({ subjectId, hat })));
  const answers = await Promise.all(asked.map(async ({ subjectId, hat }) => {
    const answer = await askWords(hat, subjectId);
    return answer.ok ? answer.parts.flatMap(p => p.words).map(w => ({ text: w.text, subjectId, hat, isOpen: Boolean(w.open) })) : [];
  }));
  const all = answers.flat();
  return words.map(word => all.find(w => w.text === word)).filter(Boolean);
}

export async function openAircraftMenu(anchor, aircraft, names, order) {
  const subjects = [aircraft.id, aircraft.flight?.id].filter(Boolean);
  const found = await wordsNow(subjects, names.map(([word]) => word));
  if (!anchor.isConnected || found.length === 0) return;
  const labelOf = new Map(names.map(([word, label]) => [word, label]));
  askValue(anchor, { choices: found.map(w => ({ text: labelOf.get(w.text), value: w })), pick: (w) => order(w.text, w.subjectId, w.hat) });
}
