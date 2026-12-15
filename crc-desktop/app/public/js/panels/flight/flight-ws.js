'use strict';

// What this client sends on the flight wire, and the answers (STATE-MODEL-PLAN-S3 Task 6; crc-sync
// src/flight-runtime/wire/messages.js names every message). Each sender answers a promise of its flight-ack,
//   { ok: true, itemId? } | { ok: false, refusal: { code, detail?, by?, candidates?, entries?, action? } }
// and never rejects: a dead socket answers NOT_CONNECTED at once, a dropped one CONNECTION_LOST. Nothing is shown before
// the server answered, and nothing is sent again by itself: the controller still has the typed text.
//
// The resync: the heartbeat names the flight store's seq and lifetime. Ahead of ours on two beats in a row (one delta may
// be under way) or another lifetime is a change we never received: ask for a snapshot, once, and again after
// RESYNC_RETRY_HEARTBEATS beats without one. A delta after a gap asks at once (flight-messages.js).

import { sendEfsp, _sendEfsp, settleEfspAck } from '../efsp/efsp-ws.js';
import { addEfspMessageObserver } from '../efsp/efsp-message-registry.js';
import { RESYNC_RETRY_HEARTBEATS } from '../efsp/sync-cursor.js';
import { flightPosition } from './flight-store.js';

/** The wire's ack, and efsp-ws.js's own answer for a request that never got one (`reason`), as one shape. */
const outcomeOf = (ack) => {
  if (ack.ok === false && !ack.refusal) return { ok: false, refusal: { code: ack.reason } };
  const { version, type, clientMutationId, ...outcome } = ack;
  return outcome;
};

function request(type, hat, body) {
  return new Promise((resolve) => {
    sendEfsp({ version: 1, type, clientMutationId: crypto.randomUUID(), hat, ...body },
      { onAck: (ack) => { resolve(outcomeOf(ack)); return true; } });
  });
}

/**
 * A typed line on a strip or a place, one action or several.
 * @param {{ facts: Object<string, number>, relations: Object<string, number> }} basedOn every version on it as the
 *   controller read it, facts by name, relations by id: what the text writes is the server's to say
 */
export function sendEntry(hat, subjectId, text, basedOn) {
  return request('flight-entry', hat, { subjectId, text, basedOn });
}

/** @param {string} answer the request's `grant`, `grantWithRestrictions`, `standBy`, `unable` or `withdraw` */
export function sendAnswer(hat, requestId, answer, args) {
  return request('flight-answer', hat, { requestId, answer, ...(args ? { args } : {}) });
}

export function sendUndo(hat, subjectId) { return request('flight-undo', hat, { subjectId }); }

/** @param {{ callsign: string, rules: string, airborne: boolean, aircraft?: object }} spec */
export function sendCreate(hat, spec) { return request('flight-create', hat, spec); }

export function sendEnd(hat, subjectId) { return request('flight-end', hat, { subjectId }); }

/** @param {string|number|null} trackId null unbinds */
export function sendBind(hat, subjectId, trackId) { return request('flight-bind', hat, { subjectId, trackId }); }

/** @param {{ order?: number, colour?: string, remarks?: string, dismissed?: boolean }} marks the hat's Facility's own */
export function sendView(hat, subjectId, marks) { return request('flight-view', hat, { subjectId, ...marks }); }

/**
 * The words valid now for this hat behind `text`, the finished words of a line: `{ ok: true, hat, subjectId, flightSeq,
 * parts: [{ before, words: [{ text, open, fact }] }] }`, each part's words behind its text `before`; or a refusal.
 */
export function askWords(hat, subjectId, text = '') { return request('flight-suggest', hat, { subjectId, ...(text ? { text } : {}) }); }

/** flight-messages.js: an ack, or the words frame, which is the flight-suggest's answer. */
export function settleFlightAnswer(frame) { settleEfspAck({ ok: true, ...frame }); }

let _behind = 0;          // heartbeats in a row ahead of us
let _waited = null;       // heartbeats since the resync went out; null: none under way

export function requestFlightResync(reason) {
  if (_waited !== null) return;
  _waited = 0;
  console.warn('[flight] resync requested:', reason);
  _sendEfsp({ version: 1, type: 'flight-resync' });
}

function noteHeartbeat({ flightSeq, flightEpoch }) {
  const at = flightPosition();
  if (!at || !Number.isFinite(flightSeq)) return;
  if (_waited !== null && ++_waited >= RESYNC_RETRY_HEARTBEATS) _waited = null;
  if (flightEpoch !== at.epoch) { requestFlightResync('another lifetime of the flight store'); return; }
  _behind = flightSeq > at.seq ? _behind + 1 : 0;
  if (_behind >= 2) requestFlightResync('the heartbeat names a change never received');
}

addEfspMessageObserver((msg) => {
  if (msg.type === 'flight-snapshot') { _waited = null; _behind = 0; }
  if (msg.type === 'efsp-heartbeat') noteHeartbeat(msg);
});
