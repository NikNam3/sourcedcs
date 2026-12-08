'use strict';
import { isSyncOpen, sendToSync } from '../../sync.js';
import { efspFrameGapsOf } from './efsp-state.js';
import { ageResyncs, beginResync, endResyncs, heartbeatGaps, resyncPositionOf } from './sync-cursor.js';
import { addEfspMessageObserver } from './efsp-message-registry.js';
import { markEfspChanged } from './efsp-change-bus.js';
import { getSignedOnPositions, observerKeys, setObserverKeys, setSignedOnAt } from './signed-on-state.js';

export { getActingPositions, getSignedOnPositions, isObserverAt } from './signed-on-state.js';

// Client-side EFSP WebSocket helpers — builds the efsp-set-positions, efsp-resync, airspace, frequency and
// conflict-suppress messages and sends them via sync.js's sendToSync(). Since state model stage 2 (Task 17) there is no
// Strip Mutation, no Undo, no CreateStrip and no pending-Mutation replay: the Board is gone, and stage 3 sends on the
// flight wire.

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
// (efsp-messages.js, airspace-panel.js, frequency-panel.js).
//
// `onAck(ack)` returns true when it has shown the outcome itself, so the caller skips its default surface (the red
// refusal banner). Nothing is replayed after a reconnect: every request left is cheap to reissue by hand.
const _acks = new Map(); // clientMutationId -> { onAck }

export function sendEfsp(msg, { onAck } = {}) {
  const id = msg.clientMutationId;
  if (onAck) _acks.set(id, { onAck });
  if (_sendEfsp(msg) === false && onAck) {
    // Nothing went out, so no ack will ever come: answer the continuation now, but after the caller has stored the id.
    queueMicrotask(() => settleEfspAck({ clientMutationId: id, ok: false, reason: 'NOT_CONNECTED', detail: 'not connected to crc-sync' }));
  }
  return id;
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
    settleEfspAck({ clientMutationId: id, ok: false, reason: 'CONNECTION_LOST', detail: 'the connection to crc-sync dropped before the answer came' });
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
 * The one visible line a sign-on notice is shown on registers here. The Strip panel's combination line was that line;
 * until stage 3's client registers one, a notice is only logged.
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
 * Position this controller was Primary at that someone else took meanwhile is unticked here, with one line saying so.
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
  for (const [f, ids] of Object.entries(byFacility)) sendEfspSetPositions(f, getSignedOnPositions(f).filter(p => !ids.includes(p)));
  _notice(`Reconnected: ${lost.map(k => k.split('/')[1]).join(', ')} taken by someone else meanwhile, signed off`);
}

/**
 * An airspace op (schedule/request/approve/release/return, the definition ops): it targets an airspace, so it carries
 * no Facility routing.
 */
export function sendEfspAirspaceMutation(actingPositionId, airspaceId, baseRev, op, extra = {}, { onAck } = {}) {
  const clientMutationId = efspClientMutationId();
  // `extra` carries `baseDefRev` for the definition ops (docs/adr/0098 §4): the revision the form was opened on, which
  // the server checks field by field. Returns the id so the caller can match the ack to the form that sent it.
  return sendEfsp({
    version: 1, type: 'efsp-airspace-mutation',
    clientMutationId,
    airspaceId, baseRev, actingPositionId, op, ...extra,
  }, { onAck });
}

/**
 * Suppress (or restore) one conflict alert at one of this controller's Positions (crc-sync's docs/adr/0145). Not a store
 * op: nothing is replayed after a reconnect, and the suppression ends by itself with the alert.
 */
export function sendEfspConflictSuppress(actingPositionId, conflictId, suppress, { onAck } = {}) {
  return sendEfsp({
    version: 1, type: 'efsp-conflict-suppress',
    clientMutationId: efspClientMutationId(),
    conflictId, actingPositionId, suppress,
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
 * Resync one cursor (guide §5.6, docs/adr/0106): an `efsp-resync` says where this client is (the seq and the epoch it
 * last read) for one store (`store:<key>`). The server answers with an `efsp-resync-reply` carrying its slice. Does nothing for a cursor we hold
 * no position for (the connect-time snapshot is the answer there) and holds a second request while one is in flight;
 * a lost answer is retried after RESYNC_RETRY_HEARTBEATS heartbeats (counted in heartbeats, not time: the heartbeat
 * is the one signal this client already trusts to tick).
 */
function requestEfspResync(name, reason) {
  const at = resyncPositionOf(name);
  if (!at || !beginResync(name)) return false;
  _sendEfsp({ version: 1, type: 'efsp-resync', ...at });
  console.warn('[efsp] resync requested for', name, '-', reason);
  return true;
}

/**
 * The one sync trigger, registered as the registry's observer, so it runs before the family's handler on every
 * frame: a delta from another store lifetime (or one that skipped a seq) asks for a resync; a store reply or a snapshot
 * answers one; each heartbeat ages the requests in flight and asks for a resync when it shows a change we never received.
 */
function noteEfspFrameForSync(msg) {
  for (const name of efspFrameGapsOf(msg)) requestEfspResync(name, 'lifetime changed or a delta was missed');
  if (msg.type === 'efsp-resync-reply' && (msg.answer === 'stores' || msg.stores)) endResyncs('store:'); // a store left out was current
  if (msg.type === 'efsp-heartbeat') {
    ageResyncs();
    for (const name of heartbeatGaps(msg)) requestEfspResync(name, 'heartbeat names a seq or lifetime we never received');
  }
}
addEfspMessageObserver(noteEfspFrameForSync);

// ESM-1: replaces one of the senders for every importer (live binding). The classic page let a caller assign the
// global `sendEfsp…`; the e2e specs use this setter (e2e/helpers/modules.js), and unit tests may too.
export function setEfspSender(name, fn) {
  switch (name) {
    case 'sendEfspSetPositions': sendEfspSetPositions = fn; break;
    case 'sendEfspAirspaceMutation': sendEfspAirspaceMutation = fn; break;
    case 'sendEfspFrequencyMutation': sendEfspFrequencyMutation = fn; break;
    case 'sendEfspConflictSuppress': sendEfspConflictSuppress = fn; break;
    case '_sendEfsp': _sendEfsp = fn; break;
    default: throw new TypeError(`setEfspSender: ${name} is not a replaceable sender`);
  }
}
