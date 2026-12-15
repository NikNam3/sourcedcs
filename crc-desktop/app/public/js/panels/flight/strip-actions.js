'use strict';

// What a click or a key on a strip sends, and what is said when the server does not take it (STATE-MODEL-PLAN-S3 Task 8).
// Nothing is shown before the answer (H197). Each action answers its ack, for a caller that waits (a popup, the command
// line). One request button sends once: a second click while the answer is under way does nothing.

import { flightRecord } from './flight-store.js';
import { refusalWords } from './refusal-words.js';
import { sayOnStripLine } from './strip-line.js';
import { sendAnswer, sendEntry } from './flight-ws.js';

const _granting = new Set(); // request ids

/** `VIPER11 CTO 05: not released` on the panel's line, or the line cleared. */
export function showOutcome(subjectId, what, ack) {
  const name = flightRecord(subjectId)?.callsign ?? subjectId;
  sayOnStripLine(ack.ok ? '' : `${[name, what].filter(Boolean).join(' ')}: ${refusalWords(ack.refusal)}`);
  return ack;
}

export async function grantRequest(hat, request) {
  if (_granting.has(request.id)) return null;
  _granting.add(request.id);
  const ack = await sendAnswer(hat, request.id, 'grant');
  _granting.delete(request.id);
  return showOutcome(request.subjectId, '', ack);
}

/** The flight called in on this hat's frequency. */
export async function checkIn(hat, id) {
  return showOutcome(id, 'CI', await sendEntry(hat, id, 'CI', flightRecord(id).facts.frequency.version));
}
