'use strict';

// What a click or a key on a strip sends, and what is said when the server does not take it (STATE-MODEL-PLAN-S3 Task 8).
// Nothing is shown before the answer (H197). Each action answers its ack, for a caller that waits (a popup, the command
// line). One request button sends once: a second click while the answer is under way does nothing.

import { flightHats, flightPlaces, flightRecord, optionsAt, relationsOf } from './flight-store.js';
import { headOf, normal } from './command-line-model.js';
import { endName } from './fact-text.js';
import { refusalWords } from './refusal-words.js';
import { sayOnStripLine } from './strip-line.js';
import { sendAnswer, sendEntry, sendUndo } from './flight-ws.js';

const _granting = new Set(); // request ids

/** `VIPER11 TO 05: not released` on the panel's line, or the line cleared. */
export function showOutcome(subjectId, what, ack) {
  const name = flightRecord(subjectId)?.callsign ?? endName(subjectId);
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

/** The versions of everything on a strip or a place as it stands now: what an entry made from it is based on. */
export function versionsNow(id) {
  const record = flightRecord(id) ?? flightPlaces().find(p => p.id === id);
  return {
    facts: Object.fromEntries(Object.entries(record?.facts ?? {}).map(([fact, f]) => [fact, f.version])),
    relations: Object.fromEntries(relationsOf(id).map(r => [r.kind, r.version])),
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

/** The fact a name writes that the server lists nowhere (a fix typed alone). */
const factOfNames = (id, hat) => Object.values(optionsAt(id, hat) ?? {}).find(o => o.anyName)?.fact ?? null;

/**
 * A typed entry on a strip or a place; its sender shows what comes of it. When the server names another hat of this
 * controller as the one that may make it (the tower's strip, the taxi that is Ground's, both worked by one person), it
 * is made as that hat.
 * @param {object} [seen] versionsNow() of when the controller read it
 * @param {string|null} [offered] the fact or relation kind the word writes, when the server offered it
 */
export async function sendTyped(hat, id, text, seen = versionsNow(id), offered = null) {
  const writes = factByToken(id, hat, text) ?? offered ?? factOfNames(id, hat);
  const basedOn = seen.facts[writes] ?? seen.relations[writes] ?? null;
  const ack = await sendEntry(hat, id, text, basedOn);
  const by = ack.ok || ack.refusal.code !== 'NOT_WRITER' ? null : ack.refusal.by;
  return by !== hat && flightHats().includes(by) ? sendEntry(by, id, text, basedOn) : ack;
}

/** sendTyped(), the outcome on the panel's line. */
export const enter = async (hat, id, text, seen, offered) => showOutcome(id, text, await sendTyped(hat, id, text, seen, offered));

/** The flight called in on this hat's frequency. */
export const checkIn = (hat, id) => enter(hat, id, 'CI');

export async function undo(hat, id) { return showOutcome(id, 'UNDO', await sendUndo(hat, id)); }
