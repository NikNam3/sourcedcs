'use strict';

// The flight wire's frames (STATE-MODEL-PLAN-S2 Task 12; docs/wip/DES-STATE-MODEL.md §5.7, §8; questions.md Q41). Every
// server -> client flight frame is built here.
//   flight-ack       { version, type, clientMutationId, ok, refusal?: { code, detail?, by?, candidates?, heldBy? },
//                    itemId? }   to the sender alone. The refusal is copied key by key, never spread: a refusal's
//                    `heldBy` (CALLSIGN_IN_USE, CODE_IN_USE: the other flight) is not the ack's subject (mid review)
//   flight-snapshot  { version, type, flightSeq, flightEpoch, missionId, hats, records, relations, requests, places,
//                    views, sections, options, items }   what one session's hats see (session-view.js)
//   flight-delta     { version, type, flightSeq, flightEpoch, records: { updated, removed }, relations, requests,
//                    places (each { updated, removed }), views, sections, options, items }   one per store change per
//                    session (view-diff.js)
// A store change, a 1 Hz tick or a mission reset leaves the wire as one *change frame* (`changeFrame`): a flight-delta
// whose per-session content is not in it yet. The hub hands it to `filterForSession` for each session (WsHub#deliverEfsp,
// the one delivery path, DES §8), which answers that session's delta or snapshot. What the change was rides under a
// Symbol key, which JSON leaves out: a change frame sent without its filter carries only the sequence and nothing a
// session may not see.

const { VERSION } = require('./messages.js');

const ACK = 'flight-ack';
const SNAPSHOT = 'flight-snapshot';
const DELTA = 'flight-delta';
const FRAME_TYPES = Object.freeze([ACK, SNAPSHOT, DELTA]);

const CHANGE = Symbol('flight-change');
const CHANGE_KINDS = Object.freeze(['change', 'tick', 'reset']);
const REFUSAL_KEYS = Object.freeze(['detail', 'by', 'candidates', 'heldBy']);

/** The ack's refusal: the code and the keys a client reads, each copied (see the head). */
function refusalOf(r) {
  const out = { code: r.refusal };
  for (const k of REFUSAL_KEYS) if (r[k] !== undefined) out[k] = r[k];
  return out;
}

/**
 * @param {string|null} clientMutationId
 * @param {{ ok: true, itemId?: string } | { ok: false, refusal: object }} outcome
 */
function ackFrame(clientMutationId, outcome) {
  const head = { version: VERSION, type: ACK, clientMutationId, ok: outcome.ok };
  if (!outcome.ok) return { ...head, refusal: refusalOf(outcome.refusal) };
  return outcome.itemId ? { ...head, itemId: outcome.itemId } : head;
}

/** @param {{ seq, epoch, missionId }} sync @param {object} body session-view.js snapshotBody */
function snapshotFrame(sync, body) {
  return { version: VERSION, type: SNAPSHOT, flightSeq: sync.seq, flightEpoch: sync.epoch, missionId: sync.missionId, ...body };
}

/** @param {{ seq, epoch }} sync @param {object} body view-diff.js deltaBody */
function deltaFrame(sync, body) {
  return { version: VERSION, type: DELTA, flightSeq: sync.seq, flightEpoch: sync.epoch, ...body };
}

/**
 * A change frame (see the head).
 * @param {{ seq, epoch }} sync
 * @param {'change'|'tick'|'reset'} kind
 * @param {object[]} [items] the store change's items (onChange)
 */
function changeFrame(sync, kind, items = []) {
  if (!CHANGE_KINDS.includes(kind)) throw new Error(`changeFrame: unknown kind ${kind}`);
  return { version: VERSION, type: DELTA, flightSeq: sync.seq, flightEpoch: sync.epoch, [CHANGE]: { kind, items } };
}

/** @returns {{ kind, items } | null} what a change frame carries, null for any other frame */
const changeOf = (frame) => (frame && typeof frame === 'object' && frame[CHANGE]) || null;

module.exports = { FRAME_TYPES, ackFrame, snapshotFrame, deltaFrame, changeFrame, changeOf };
