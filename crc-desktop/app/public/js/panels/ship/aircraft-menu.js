'use strict';

// What can be told one aircraft at the ship, from its row or its symbol: the words valid now, asked of the server for every Position of this
// session (flight-suggest) and named as they are said there. The words are sent as the strips' are.
//   openAircraftMenu(anchor, aircraft, menu, order)
//     menu { names: [[word, label]], facts?: [fact], hasRemark? }   the words offered, in this order; `facts`: every word of these facts behind
//                                                                   them (whom to contact, which tanker); `hasRemark`: a note on its strip
//   askRemark(anchor, aircraft)    that note alone
//   TOWER_MENU · MARSHAL_MENU · DEPARTURE_MENU · TANKER_MENU

import { flightHats } from '../flight/flight-store.js';
import { askWords, sendView } from '../flight/flight-ws.js';
import { askValue } from './ask-value.js';

const EMERGENCY = [['MAYDAY', 'EMERGENCY'], ['X MAYDAY', 'EMERGENCY OVER']];
/** The Air Boss (CV NATOPS 4.1.3, 6.2, 6.5.4, 6.8). */
export const TOWER_MENU = Object.freeze({ names: [['HOLD', 'HOLD'], ['X HOLD', 'RELEASE'], ['ZONE', 'CLEAR ZONE'], ['COMM', 'CHARLIE'], ['SPIN', 'SPIN'], ['WO', 'WAVE OFF'],
  ['HOOKUP', 'HOOK UP'], ['HOOKDN', 'HOOK DOWN'], ['AGAIN', 'LAUNCH AGAIN'], ['X AGAIN', 'STAYS ABOARD'], ['BINGO', 'BINGO'], ...EMERGENCY] });
/** Marshal and Strike (CV NATOPS 6.4). */
export const MARSHAL_MENU = Object.freeze({ names: [['SWEET', 'SWEET'], ['CKIN', 'CHECKED IN'], ['ESTB', 'ESTABLISHED'], ['COMM', 'COMMENCING'], ['X COMM', 'BACK TO MARSHAL'], ['BINGO', 'BINGO'], ...EMERGENCY],
  facts: ['frequency'], hasRemark: true });
/** Departure (CV NATOPS 5.13). */
export const DEPARTURE_MENU = Object.freeze({ names: [['POPEYE', 'POPEYE'], ['ONTOP', 'ON TOP'], ['KILO', 'KILO'], ...EMERGENCY], facts: ['frequency'], hasRemark: true });
export const TANKER_MENU = Object.freeze({ names: [], facts: ['tanking'] });

const REMARK_MOST = 40;
/** A receiver is offered to be contacted; to monitor it or an advisory frequency is typed on the strip. */
const isContact = ({ text, fact }) => fact !== 'frequency' || !/^(MON |X |ADV)/.test(text);
const plainName = ({ text, fact }) => (fact === 'frequency' ? `TO ${text.replace(/^FC /, '').replaceAll('_', ' ')}` : text);

/** @returns {Promise<{ text, fact, subjectId, hat }[]>} the finished words somebody here may say now */
async function wordsNow(subjectIds) {
  const asked = subjectIds.flatMap(subjectId => flightHats().map(hat => ({ subjectId, hat })));
  const answers = await Promise.all(asked.map(async ({ subjectId, hat }) => {
    const answer = await askWords(hat, subjectId);
    return answer.ok ? answer.parts.flatMap(p => p.words).filter(w => !w.open).map(w => ({ text: w.text, fact: w.fact, subjectId, hat })) : [];
  }));
  return answers.flat();
}

/** The words of a menu among those that are valid, each once: [{ label, word }]. */
export function menuOf(words, { names, facts = [] }) {
  const named = names.map(([text, label]) => ({ label, word: words.find(w => w.text === text) })).filter(x => x.word);
  const others = facts.flatMap(fact => words.filter(w => w.fact === fact && isContact(w)));
  const once = others.filter((w, i) => others.findIndex(o => o.text === w.text) === i);
  return [...named, ...once.map(word => ({ label: plainName(word), word }))];
}

export function askRemark(anchor, { flight, remark, holder }) {
  const hats = flightHats(), hat = hats.includes(holder) ? holder : hats[0];
  if (flight) askValue(anchor, { label: 'Remark', read: (t) => t.slice(0, REMARK_MOST), typed: remark, pick: (t) => sendView(hat, flight.id, { remarks: t || null }) });
}

export async function openAircraftMenu(anchor, aircraft, menu, order) {
  const items = menuOf(await wordsNow([aircraft.id, aircraft.flight?.id].filter(Boolean)), menu);
  const canNote = menu.hasRemark && aircraft.flight;
  if (!anchor.isConnected || (items.length === 0 && !canNote)) return;
  askValue(anchor, { choices: [...items.map(({ label, word }) => ({ text: label, value: () => order(word.text, word.subjectId, word.hat) })),
    ...(canNote ? [{ text: 'REMARK', value: () => askRemark(anchor, aircraft) }] : [])], pick: (say) => say() });
}
