'use strict';

// What a key of a ship's panel sends: the words the strips send, by the Position of this session that may write them (the server's own
// options say so). Nothing is shown before the server took it; the same words are not sent twice while the first have no answer.
//   mayType(subjectId, word) -> { hat, reason }   hat null: none of this session's may, `reason` why
//   sendOrder(subjectId, text, hat?) -> the ack, or null when it was not sent; once what it changed is here too, so that another order may follow
//   refusalOf(ack) -> words, or ''

import { flightHats, itemsOf, optionsAt } from '../flight/flight-store.js';
import { headOf, normal } from '../flight/command-line-model.js';
import { refusalWords } from '../flight/refusal-words.js';
import { sendTyped } from '../flight/strip-actions.js';
import { isAdding, sendAdding } from './once-more.js';

const _waiting = new Set();

const optionFor = (options, head) => Object.values(options ?? {}).find(o => Array.isArray(o.tokens) && o.tokens.some(t => new RegExp(t).test(head)));

const NOT_ITS_WORD = 'NOT_WRITER';
function hatsFor(subjectId, text) {
  const head = headOf(normal(text).trim()), hats = flightHats();
  const may = hats.filter(hat => optionFor(optionsAt(subjectId, hat), head)?.writable);
  return may.length > 0 ? may : hats; // the server says whose word it is
}

export function mayType(subjectId, word) {
  const head = headOf(normal(word).trim());
  let reason = '';
  for (const hat of flightHats()) {
    const option = optionFor(optionsAt(subjectId, hat), head);
    if (option?.writable) return { hat, reason: '' };
    reason ||= option?.reason ?? '';
  }
  return { hat: null, reason };
}

const WAIT_MS = 20, TRIES = 100, AGAIN_MS = 150;
const later = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
/** The server answers before it sends the change, and refuses an order based on what was there before. */
async function arrived(subjectId, { itemId }) {
  for (let i = 0; i < TRIES && itemId && !itemsOf(subjectId).some(item => item.id === itemId); i += 1) await later(WAIT_MS);
}

/** By the Position given, else by those that may write such words, one after the other while the server says it is not theirs to say. */
export async function sendOrder(subjectId, text, given) {
  const key = `${subjectId} ${text}`, hats = given ? [given] : hatsFor(subjectId, text);
  if (hats.length === 0 || _waiting.has(key)) return null;
  _waiting.add(key);
  try {
    let ack = null;
    for (const hat of hats) {
      const send = () => sendTyped(hat, subjectId, text);
      ack = await (isAdding(text) ? sendAdding(send, () => later(AGAIN_MS)) : send());
      if (ack?.ok || ack?.refusal?.code !== NOT_ITS_WORD) break;
    }
    if (ack?.ok) await arrived(subjectId, ack);
    return ack;
  } finally { _waiting.delete(key); }
}

export const refusalOf = (ack) => (ack && !ack.ok ? refusalWords(ack.refusal) : '');
/** The server asks whether it is really meant: the same words with CFM do it. */
export const wantsConfirm = (ack) => ['DECK_IN_USE', 'JETS_WAITING'].includes(ack?.refusal?.code);
