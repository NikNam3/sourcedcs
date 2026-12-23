'use strict';
import { isSyncOpen, sendToSync } from '../../sync.js';
import { markEfspChanged } from './efsp-change-bus.js';
import { coverageSignedOnPositions } from '../../picture.js';
import { combinesNeighbours } from './facility-topology.js';
import { getSignedOnPositions, observerKeys, setObserverKeys, setSignedOnAt } from './signed-on-state.js';

export { getActingPositions, getSignedOnPositions, isObserverAt } from './signed-on-state.js';

// Client-side EFSP WebSocket helpers: the efsp-set-positions, frequency, alert-suppress and stereo-filing messages, and the one way every
// request gets its answer (`sendEfsp`, `sendForAnswer`), which the flight and airspace wires use too.

// WP4A (docs/adr/0013): keyed by facilityId. What the server has this session signed on at lives in signed-on-state.js.
let _ackedByFacility = {};     // facilityId -> the last `signedOn` the SERVER acknowledged (e2e waits on this, not on the claim)
let _declaredByFacility = {};   // facilityId -> positionIds the controller asked for
let _primaryKeys = new Set();   // 'facility/position' where the controller is Primary (coverage message)
let _redeclare = null;          // { expectPrimary, acksPending } while a reconnect's re-declaration is in flight

function efspClientMutationId() {
  // crypto.randomUUID() is available in Electron's Chromium renderer (and
  // any modern browser) with no polyfill — same API crc-sync uses server-side.
  return crypto.randomUUID();
}

// sendToSync() (sync.js) silently drops a message if the WebSocket isn't
// OPEN at the moment of the call — correct for its existing callers, but
// an EFSP action that gets silently dropped is indistinguishable from a
// broken button. Warn loudly here instead, since this is the one place
// every EFSP send passes through.
export function _sendEfsp(msg) {
  if (!isSyncOpen()) {
    console.warn('[efsp] WebSocket not open — message NOT sent (silently dropped by sendToSync):', msg);
    return false;
  }
  sendToSync(msg);
  return true;
}

// The one ack path (DESK-ACKS). Every EFSP request that wants its answer goes through sendEfsp(msg, { onAck }): the
// continuation is kept by clientMutationId and run by settleEfspAck() when the family's ack handler sees the ack
// (efsp-messages.js, frequency-panel.js, flight-messages.js, airspace-messages.js).
//
// `onAck(ack)` returns true when it has shown the outcome itself, so the caller skips its default surface (the red
// refusal banner). Nothing is replayed after a reconnect: every request left is cheap to reissue by hand.
const _acks = new Map(); // clientMutationId -> { onAck }

export function sendEfsp(msg, { onAck } = {}) {
  const id = msg.clientMutationId;
  if (onAck) _acks.set(id, { onAck });
  if (_sendEfsp(msg) === false && onAck) {
    // Nothing went out, so no ack will ever come: answer the continuation now, but after the caller has stored the id.
    queueMicrotask(() => settleEfspAck({ clientMutationId: id, ok: false, refusal: { code: 'NOT_CONNECTED', detail: 'not connected to crc-sync' } }));
  }
  return id;
}

/**
 * A request whose ack is its answer, as a promise that never rejects: `{ ok: true, … } | { ok: false, refusal: { code, … } }`, a
 * request that never got one included.
 */
export function sendForAnswer(msg) {
  return new Promise((resolve) => {
    sendEfsp({ ...msg, clientMutationId: efspClientMutationId() }, { onAck: ({ version, type, clientMutationId, ...answer }) => {
      resolve(answer);
      return true;
    } });
  });
}

/** The family's ack handler calls this. True when the request's own continuation handled the outcome (skip the default surface). */
export function settleEfspAck(ack) {
  const entry = _acks.get(ack.clientMutationId);
  if (!entry) return false;
  _acks.delete(ack.clientMutationId);
  return entry.onAck(ack) === true;
}

/**
 * A (re)connect: a request that was in flight on the dead socket will never be answered. Each continuation hears
 * `CONNECTION_LOST`, so a form never waits forever.
 */
export function orphanEfspAcks() {
  for (const id of [..._acks.keys()]) {
    settleEfspAck({ clientMutationId: id, ok: false, refusal: { code: 'CONNECTION_LOST', detail: 'the connection to crc-sync dropped before the answer came' } });
  }
}

export function _resetEfspAcksForTest() { _acks.clear(); }

/**
 * Sets the FULL signed-on-Position set for ONE Facility — mirrors position-store.js's own "declare your full set each call" contract, per Facility (docs/adr/0013: each Facility has its own PositionStore instance server-side).
 * `_declared` is what the controller asked for and is re-sent on every connect; signed-on-state.js holds what
 * the server said (the ack's `signedOn`), set optimistically here until the ack lands.
 */
export function sendEfspSetPositions(facilityId, signedOn) {
  _notice(''); // a new declaration answers the reconnect notice
  _declaredByFacility[facilityId] = [...signedOn];
  setSignedOnAt(facilityId, signedOn);
  _sendEfsp({ version: 1, type: 'efsp-set-positions', facilityId, signedOn });
}

/** What the server last acknowledged as signed on at this Facility (not the optimistic claim). */
export function getAckedPositions(facilityId) { return [...(_ackedByFacility[facilityId] || [])]; }

let _noticeListener = null;
/**
 * The one visible line a sign-on notice is shown on registers here (the STRIPS panel's, panels/flight/strips-panel.js).
 */
export function setSignOnNoticeListener(fn) { _noticeListener = fn; }
function _notice(text) {
  if (_noticeListener) _noticeListener(text);
  else if (text) console.warn('[efsp]', text);
}

/**
 * A (re)connect: the server signs a closed session off after its grace, so declare again what the controller had.
 * The ack is the truth (noteEfspPositionsAck) and the coverage that follows says Primary or Observer.
 */
export function redeclareEfspPositions() {
  orphanEfspAcks();
  const facilities = Object.keys(_declaredByFacility).filter(f => _declaredByFacility[f].length > 0);
  _redeclare = facilities.length ? { expectPrimary: new Set(_primaryKeys), acksPending: new Set(facilities) } : null;
  for (const f of facilities) _sendEfsp({ version: 1, type: 'efsp-set-positions', facilityId: f, signedOn: _declaredByFacility[f] });
}

/**
 * A window that declared nothing yet, and the server has its controller signed on: a restart inside the grace, or a second
 * window. Those Positions are this window's too.
 */
export function adoptSignedOn() {
  if (Object.keys(_declaredByFacility).length) return;
  for (const { facilityId, positionId } of coverageSignedOnPositions) {
    _declaredByFacility[facilityId] = [...(_declaredByFacility[facilityId] ?? []), positionId];
    setSignedOnAt(facilityId, _declaredByFacility[facilityId]);
  }
}

/** The server's `efsp-positions-ack`: adopt `signedOn` as the truth. */
export function noteEfspPositionsAck(msg) {
  const f = msg.facilityId;
  if (!f || !Array.isArray(msg.signedOn)) return;
  const asked = _declaredByFacility[f] || [];
  _ackedByFacility[f] = [...msg.signedOn];
  setSignedOnAt(f, msg.signedOn);
  _declaredByFacility[f] = [...msg.signedOn];
  if (_redeclare) {
    _redeclare.acksPending.delete(f);
    const dropped = asked.filter(p => !msg.signedOn.includes(p));
    if (dropped.length) _notice(`Reconnected: ${dropped.join(', ')} could not be signed on again`);
  }
}

/**
 * A `coverage` message's `signedOnPositions` (app.js): who is Primary where. After a reconnect's re-declaration, a
 * Position this controller was Primary at that someone else took meanwhile is signed off here, with one line saying so; a
 * sector stays, as Observer, since without it the others might not hang together.
 */
export function noteCoveragePositions(list) {
  const observer = new Set(list.filter(p => p.isPrimary === false).map(p => `${p.facilityId}/${p.positionId}`));
  const primary = new Set(list.filter(p => p.isPrimary).map(p => `${p.facilityId}/${p.positionId}`));
  const same = (a, b) => a.size === b.size && [...a].every(k => b.has(k));
  const changed = !same(observer, observerKeys()) || !same(primary, _primaryKeys);
  setObserverKeys(observer);
  _primaryKeys = primary;
  // Primary or Observer decides what a panel offers (getActingPositions): every panel that reads it hears 'positions'.
  if (changed) markEfspChanged('positions');
  if (!_redeclare || _redeclare.acksPending.size > 0) return;
  const { expectPrimary } = _redeclare;
  _redeclare = null;
  const lost = [...expectPrimary].filter(k => observerKeys().has(k));
  if (!lost.length) return;
  const byFacility = {};
  for (const k of lost) { const [f, p] = k.split('/'); (byFacility[f] = byFacility[f] || []).push(p); }
  for (const [f, ids] of Object.entries(byFacility)) if (!combinesNeighbours(f)) sendEfspSetPositions(f, getSignedOnPositions(f).filter(p => !ids.includes(p)));
  _notice(`Reconnected: ${lost.map(k => k.split('/')[1]).join(', ')} taken by someone else meanwhile`);
}

/**
 * Suppress (or restore) one alert at one of this controller's Positions (crc-sync's docs/adr/0145). Not a store op:
 * nothing is replayed after a reconnect, and the suppression ends by itself with the alert.
 */
export function sendEfspAlertSuppress(actingPositionId, alertId, suppress, { onAck } = {}) {
  return sendEfsp({
    version: 1, type: 'efsp-alert-suppress',
    clientMutationId: efspClientMutationId(),
    alertId, actingPositionId, suppress,
  }, { onAck });
}

/** The tower's runway safety inhibit (crc-sync alerts/inhibit-wire.js): a target's (`trackId`) or the arrival alerts'. */
export function sendAlertInhibit(actingPositionId, what, on, trackId = undefined, { onAck } = {}) {
  return sendEfsp({
    version: 1, type: 'efsp-alert-inhibit',
    clientMutationId: efspClientMutationId(),
    what, on, actingPositionId, ...(trackId !== undefined ? { trackId: String(trackId) } : {}),
  }, { onAck });
}

/**
 * A frequency op (crc-sync docs/adr/0171): SetFrequency / AddFrequency / RemoveFrequency by key, which crc-sync sends to
 * the SOT. `actingPositionId` is a Position of `facilityId` this controller is Primary at (the server's gate). No baseRev
 * (the SOT's expect precondition and audit row).
 */
export function sendEfspFrequencyMutation(actingPositionId, facilityId, op, { onAck } = {}) {
  return sendEfsp({
    version: 1, type: 'efsp-frequency-mutation',
    clientMutationId: efspClientMutationId(),
    facilityId, actingPositionId, op,
  }, { onAck });
}

/**
 * Files a stereo flight plan (crc-sync docs/wip/DES-STEREO.md §5) from `actingPositionId`, a Position whose `mayFile` is
 * true: `{ callsign, aircraft, stereo, at? }`, `aircraft` as typed (`F16`, `2/F16`), `at` a mission hhmm. Its answer as
 * sendForAnswer gives it, the plan's id in `planId`.
 */
export function sendPlanFile(actingPositionId, filing) {
  return sendForAnswer({ version: 1, type: 'efsp-plan-file', actingPositionId, ...filing });
}

// ESM-1: replaces one of the senders for every importer (live binding). The classic page let a caller assign the
// global `sendEfsp…`; the e2e specs use this setter (e2e/helpers/modules.js), and unit tests may too.
export function setEfspSender(name, fn) {
  switch (name) {
    case 'sendEfspSetPositions': sendEfspSetPositions = fn; break;
    case 'sendEfspFrequencyMutation': sendEfspFrequencyMutation = fn; break;
    case 'sendEfspAlertSuppress': sendEfspAlertSuppress = fn; break;
    case '_sendEfsp': _sendEfsp = fn; break;
    default: throw new TypeError(`setEfspSender: ${name} is not a replaceable sender`);
  }
}
