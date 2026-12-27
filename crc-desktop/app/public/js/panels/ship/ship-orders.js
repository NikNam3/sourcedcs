'use strict';

// What a key of a ship's panel sends: the words the strips send, by the Position of this session that may write them (the server's own
// options say so). Nothing is shown before the server took it; the same words are not sent twice while the first have no answer.
//   mayType(subjectId, word) -> { hat, reason }   hat null: none of this session's may, `reason` why
//   sendOrder(subjectId, text, hat?) -> the ack, or null when it was not sent
//   refusalOf(ack) -> words, or ''

import { flightHats, optionsAt } from '../flight/flight-store.js';
import { headOf, normal } from '../flight/command-line-model.js';
import { refusalWords } from '../flight/refusal-words.js';
import { sendTyped } from '../flight/strip-actions.js';

const _waiting = new Set();

const optionFor = (options, head) => Object.values(options ?? {}).find(o => Array.isArray(o.tokens) && o.tokens.some(t => new RegExp(t).test(head)));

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

export async function sendOrder(subjectId, text, hat = mayType(subjectId, text).hat ?? flightHats()[0]) {
  const key = `${subjectId} ${text}`;
  if (!hat || _waiting.has(key)) return null;
  _waiting.add(key);
  try { return await sendTyped(hat, subjectId, text); } finally { _waiting.delete(key); }
}

export const refusalOf = (ack) => (ack && !ack.ok ? refusalWords(ack.refusal) : '');
/** The server asks whether it is really meant: the same words with CFM do it. */
export const wantsConfirm = (ack) => ['DECK_IN_USE', 'JETS_WAITING'].includes(ack?.refusal?.code);
