'use strict';

// The words valid now on the selected strip (STATE-MODEL-PLAN-S3 Task 9): asked of the server when a strip is selected and
// REASK_MS after its last change. An answer that comes after another strip was selected, or after a later question, is
// dropped. While a new answer is under way the old words stay.

import { markEfspChanged, onEfspChanged, ORDER } from '../efsp/efsp-change-bus.js';
import { flightRecord, openRequestsFor, optionsAt, relationsOf } from './flight-store.js';
import { askWords } from './flight-ws.js';
import { selectedStrip } from './selection.js';

const REASK_MS = 150;

let _words = [];
let _key = null;      // the strip _words are for
let _question = 0;
let _seen = [];       // the selected strip's parts as last asked about
let _timer = null;

const keyOf = (s) => s && `${s.id}@${s.hat}`;
const partsOf = ({ id, hat }) => [flightRecord(id), optionsAt(id, hat), ...openRequestsFor(id), ...relationsOf(id)];
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

/** @returns {{ text: string, open: boolean, fact: string }[]} */
export const currentWords = () => _words;

/** Asks now. @returns {Promise<object[]>} the words, as they are when the answer is in */
export async function refreshWords() {
  const strip = selectedStrip();
  clearTimeout(_timer);
  _seen = strip ? partsOf(strip) : [];
  const question = ++_question;
  if (_key !== keyOf(strip)) { _key = keyOf(strip); _words = []; markEfspChanged('stripWords'); }
  if (!strip) return _words;
  const answer = await askWords(strip.hat, strip.id);
  if (question !== _question || !answer.ok) return _words;
  _words = answer.words;
  markEfspChanged('stripWords');
  return _words;
}

onEfspChanged('selection', refreshWords, { order: ORDER.RESOLVE });
onEfspChanged('flights', () => {
  const strip = selectedStrip();
  if (keyOf(strip) !== _key) { refreshWords(); return; }
  if (!strip || same(partsOf(strip), _seen)) return;
  _seen = partsOf(strip);
  clearTimeout(_timer);
  _timer = setTimeout(refreshWords, REASK_MS);
}, { order: ORDER.RESOLVE });
