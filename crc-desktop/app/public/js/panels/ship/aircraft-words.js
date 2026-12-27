'use strict';

// The words valid now for an aircraft at the ship, asked of the server for every Position of this session (flight-suggest).
//   wordsNow(subjectIds) -> [{ text, open, fact, subjectId, hat }]

import { flightHats } from '../flight/flight-store.js';
import { askWords } from '../flight/flight-ws.js';

export async function wordsNow(subjectIds) {
  const asked = subjectIds.flatMap(subjectId => flightHats().map(hat => ({ subjectId, hat })));
  const answers = await Promise.all(asked.map(async ({ subjectId, hat }) => {
    const answer = await askWords(hat, subjectId);
    return answer.ok ? answer.parts.flatMap(p => p.words).map(({ text, open, fact }) => ({ text, open, fact, subjectId, hat })) : [];
  }));
  return answers.flat();
}
