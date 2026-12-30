'use strict';

// What can be told one aircraft at the ship, from its row or its symbol: the words valid now, asked of the server for every Position of this
// session (flight-suggest) and named as they are said there. The words are sent as the strips' are.
//   openAircraftMenu(anchor, aircraft, menu, order, sayAck)
//     menu { names: [[word, label]], facts?: [fact], hasRemark?, isIdentifying?, isWhole? }   the words offered, in this order; `facts`: every word of these facts behind
//                                                                   them (whom to contact, which tanker); `hasRemark`: a note on its strip;
//                                                                   `isIdentifying`: whose it is, LINK and SIDE; `isWhole`: also a formation, another controller's offer, and UNDO
//   askRemark(anchor, aircraft)    that note alone
//   TOWER_MENU · MARSHAL_MENU · DEPARTURE_MENU · TANKER_MENU · BOARD_MENU

import { flightHats } from '../flight/flight-store.js';
import { sendView } from '../flight/flight-ws.js';
import { askValue, placeOfKey } from './ask-value.js';
import { wordsNow } from './aircraft-words.js';
import { isUnderWay, refuseOffer, take, undoOf } from './hand-over.js';

/** What any pilot may declare (JO 7110.65 10-1-1, 10-2-5; AIM 5-5-15), and that it is over. */
const EMERGENCY = [['MINFUEL', 'MINIMUM FUEL'], ['X MINFUEL', 'FUEL IS GOOD'], ['PAN', 'URGENCY'], ['X PAN', 'URGENCY OVER'], ['MAYDAY', 'EMERGENCY'], ['X MAYDAY', 'EMERGENCY OVER']];
/** The Air Boss (CV NATOPS 4.1.3, 6.2, 6.5.4, 6.8). */
export const TOWER_MENU = Object.freeze({ names: [['HOLD', 'HOLD'], ['X HOLD', 'RELEASE'], ['UP', 'UP AND READY'], ['ZONE', 'CLEAR ZONE'], ['COMM', 'CHARLIE'], ['SPIN', 'SPIN'], ['WO', 'WAVE OFF'],
  ['HOOKUP', 'HOOK UP'], ['HOOKDN', 'HOOK DOWN'], ['AGAIN', 'LAUNCH AGAIN'], ['X AGAIN', 'STAYS ABOARD'], ['LIST', 'ON THE LAUNCH LIST'], ['BINGO', 'BINGO'], ...EMERGENCY], isIdentifying: true, isWhole: true });
/** Marshal and Strike (CV NATOPS 6.4). */
export const MARSHAL_MENU = Object.freeze({ names: [['SWEET', 'SWEET'], ['CKIN', 'CHECKED IN'], ['ESTB', 'ESTABLISHED'], ['COMM', 'COMMENCING'], ['X COMM', 'BACK TO MARSHAL'], ['BINGO', 'BINGO'], ...EMERGENCY],
  facts: ['frequency'], hasRemark: true, isIdentifying: true, isWhole: true });
/** Departure (CV NATOPS 5.13). */
export const DEPARTURE_MENU = Object.freeze({ names: [['POPEYE', 'POPEYE'], ['ONTOP', 'ON TOP'], ['KILO', 'KILO'], ...EMERGENCY], facts: ['frequency'], hasRemark: true, isWhole: true });
export const TANKER_MENU = Object.freeze({ names: [], facts: ['tanking'] });
/** STATUS BOARD is every Position's: every name of the three, and the server offers each session only what its Positions may say. */
export const BOARD_MENU = Object.freeze({ names: [...TOWER_MENU.names, ...MARSHAL_MENU.names, ...DEPARTURE_MENU.names].filter(([word], i, all) => all.findIndex(([w]) => w === word) === i),
  facts: ['frequency'], hasRemark: true, isIdentifying: true, isWhole: true });

const REMARK_MOST = 40;
const LINK = /^(X )?LINK\b/, SIDE = 'SIDE ';
const readSide = (t) => (/^\d{1,3}$/.test(t) ? t : null);
/** A receiver is offered to be contacted; to monitor it or an advisory frequency is typed on the strip. */
const isContact = ({ text, fact }) => fact !== 'frequency' || !/^(MON |X |ADV|CI$)/.test(text);
const plainName = ({ text, fact }) => (text === SIDE ? 'SIDE NUMBER' : text.startsWith('X FORM ') ? text.replace('X FORM', 'BREAK UP') : fact === 'frequency' ? `TO ${text.replace(/^FC /, '').replaceAll('_', ' ')}` : text);

/** The words of a menu among those that are valid, each once: [{ label, word }]. */
export function menuOf(all, { names, facts = [], isIdentifying = false, isWhole = false }) {
  const words = all.filter(w => !w.open || w.text === SIDE);
  const named = names.map(([text, label]) => ({ label, word: words.find(w => w.text === text) })).filter(x => x.word);
  const owners = isIdentifying ? words.filter(w => LINK.test(w.text) || w.text === SIDE) : [];
  const others = facts.flatMap(fact => words.filter(w => w.fact === fact && isContact(w)));
  const apart = isWhole ? words.filter(w => w.text.startsWith('X FORM ')) : [];
  const once = [...owners, ...others, ...apart].filter((w, i, all) => all.findIndex(o => o.text === w.text) === i);
  return [...named, ...once.map(word => ({ label: plainName(word), word }))];
}

export function askRemark(anchor, { flight, remark, holder }) {
  const hats = flightHats(), hat = hats.includes(holder) ? holder : hats[0];
  if (flight) askValue(anchor, { label: 'Remark', read: (t) => t.slice(0, REMARK_MOST), typed: remark, pick: (t) => sendView(hat, flight.id, { remarks: t || null }) });
}

/** Whom it can form up with: finished words, each once. */
const joinsOf = (words) => words.filter(w => !w.open && w.text.startsWith('FORM ')).filter((w, i, all) => all.findIndex(o => o.text === w.text) === i);

/** What is no word of its own: another controller's offer, a formation, what was done last. */
function deedsOf(anchor, aircraft, words, { say, order }) {
  const { offer } = aircraft, joins = joinsOf(words), takeBack = undoOf(aircraft);
  const askWhom = () => askValue(anchor, { choices: joins.map(w => ({ text: w.text.replace('FORM ', ''), value: w })), pick: (w) => order(w.text, w.subjectId, w.hat) });
  return [...(offer?.request ? [['TAKE IT', () => take(offer, isUnderWay(aircraft), say)], ['UNABLE', () => refuseOffer(offer, say)]] : []),
    ...(joins.length ? [['FORM UP WITH', askWhom]] : []), ...(takeBack ? [['UNDO', async () => say(await takeBack())]] : [])].map(([text, value]) => ({ text, value }));
}

/** `sayAck(ack)`: what the panel says when the server did not take it. */
export async function openAircraftMenu(key, aircraft, menu, order, sayAck) {
  const anchor = placeOfKey(key);
  const say = ({ text, subjectId, hat }) => order(text, subjectId, hat);
  const saySide = (word) => askValue(anchor, { label: 'Side number', read: readSide, typed: aircraft.side ?? '', pick: (t) => say({ ...word, text: `${SIDE}${t}` }) });
  const words = await wordsNow([...new Set([aircraft.id, aircraft.flight?.id].filter(Boolean))]), items = menuOf(words, menu), deeds = menu.isWhole ? deedsOf(anchor, aircraft, words, { say: sayAck, order }) : [];
  const canNote = menu.hasRemark && aircraft.flight;
  if (items.length === 0 && deeds.length === 0 && !canNote) return;
  askValue(anchor, { choices: [...items.map(({ label, word }) => ({ text: label, value: () => (word.text === SIDE ? saySide(word) : say(word)) })),
    ...(canNote ? [{ text: 'REMARK', value: () => askRemark(anchor, aircraft) }] : []), ...deeds], pick: (does) => does() });
}
