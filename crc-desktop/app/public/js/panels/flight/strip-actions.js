'use strict';

// What a click or a key on a strip sends, and what is said when the server does not take it (STATE-MODEL-PLAN-S3 Task 8).
// Nothing is shown before the answer (H197). Each action answers its ack, for a caller that waits (a popup, the command
// line). One request button sends once: a second click while the answer is under way does nothing.

import { flightPlaces, flightRecord, optionsAt, relationsOf, shipAircraft } from './flight-store.js';
import { headOf, normal } from './command-line-model.js';
import { refusalWords } from './refusal-words.js';
import { runwayName } from './runway-names.js';
import { sayOnStripLine } from './strip-line.js';
import { sendAnswer, sendEntry, sendUndo } from './flight-ws.js';

/** What the CI button sends. */
export const CHECK_IN = 'CI';

const _granting = new Set(); // request ids

/** `VIPER11 TO 05: not released` on the panel's line, of several actions the one refused, or the line cleared. */
export function showOutcome(subjectId, what, ack) {
  const name = flightRecord(subjectId)?.callsign ?? runwayName(subjectId);
  if (ack.ok) sayOnStripLine(ack.note ? `${[name, what].filter(Boolean).join(' ')}: ${ack.note}` : '');
  else sayOnStripLine(`${[name, ack.refusal.action ?? what].filter(Boolean).join(' ')}: ${refusalWords(ack.refusal)}`);
  return ack;
}

export async function grantRequest(hat, request) {
  if (_granting.has(request.id)) return null;
  _granting.add(request.id);
  const ack = await sendAnswer(hat, request.id, 'grant');
  _granting.delete(request.id);
  return showOutcome(request.subjectId, '', ack);
}

/** The versions of everything on a strip, a place or a ship's aircraft as it stands now: what an entry made from it is based on. */
export function versionsNow(id) {
  const record = flightRecord(id) ?? [...flightPlaces(), ...shipAircraft()].find(p => p.id === id);
  return {
    facts: Object.fromEntries(Object.entries(record?.facts ?? {}).map(([fact, f]) => [fact, f.version])),
    relations: Object.fromEntries(relationsOf(id).map(r => [r.id, r.version])),
  };
}

/** Refused because what it writes changed after the controller read it. */
export const isStale = (ack) => !ack.ok && ack.refusal.code === 'STALE_FACT';

/** The fact the typed word writes, by the server's own patterns; null for one that writes none (a relation, an answer). */
export function factByToken(id, hat, text) {
  const head = headOf(normal(text).trim());
  const options = Object.values(optionsAt(id, hat) ?? {}).filter(o => Array.isArray(o.tokens));
  return options.find(o => o.tokens.some(t => new RegExp(t).test(head)))?.fact ?? null;
}

/**
 * A typed line on a strip or a place; its sender shows what comes of it.
 * @param {object} [seen] versionsNow() of when the controller read it
 */
export const sendTyped = (hat, id, text, seen = versionsNow(id)) => sendEntry(hat, id, text, seen);

/** sendTyped(), the outcome on the panel's line. */
export const enter = async (hat, id, text, seen) => showOutcome(id, text, await sendTyped(hat, id, text, seen));

/** The flight called in on this hat's frequency. */
export const checkIn = (hat, id) => enter(hat, id, CHECK_IN);

export async function undo(hat, id) { return showOutcome(id, 'UNDO', await sendUndo(hat, id)); }
