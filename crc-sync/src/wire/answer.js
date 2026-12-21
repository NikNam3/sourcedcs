'use strict';

// The one shape of an answer on every request/answer wire (the flight, airspace, frequency, FILE, sign-on, alert and
// radio link wires). A refusal is made inside crc-sync as `{ refusal: CODE, ...extra }` (flight/refusal.js refuse,
// airspace/refusal.js no, efsp/refusals.js no) and goes on the wire as `refusal: { code, ...extra }`; the client words
// every code with one table (crc-desktop panels/flight/refusal-words.js). An answer is
//   { version: 1, type, clientMutationId, ...head, ok: true, ...extra }  or  { ..., ok: false, refusal: { code, ... } }

/** The frame envelope's version on every frame (not the wire protocol, src/wire-protocol.js, docs/adr/0103). Stays 1. */
const VERSION = 1;

/** What a refusal may carry besides its code. */
const REFUSAL_KEYS = Object.freeze(['detail', 'by', 'candidates', 'heldBy', 'entries', 'action', 'conflict']);

/** `{ refusal: CODE, ...extra }` as the wire carries it: `{ code, ...extra }`, only the known extras. */
function wireRefusal(r) {
  const out = { code: r.refusal };
  for (const k of REFUSAL_KEYS) if (r[k] !== undefined) out[k] = r[k];
  return out;
}

/**
 * An answer frame.
 * @param {string} type the ack's type
 * @param {string|null} clientMutationId the request's, echoed
 * @param {{ ok: true } | { ok: false, refusal: { refusal: string } }} outcome
 * @param {object} [head] what the answer is about, on success and refusal alike (the request's subject)
 * @param {object} [extra] what only a success carries
 */
function answerFrame(type, clientMutationId, outcome, head = {}, extra = {}) {
  const base = { version: VERSION, type, clientMutationId: clientMutationId ?? null, ...head, ok: outcome.ok === true };
  return outcome.ok === true ? { ...base, ...extra } : { ...base, refusal: wireRefusal(outcome.refusal) };
}

module.exports = { VERSION, REFUSAL_KEYS, wireRefusal, answerFrame };
