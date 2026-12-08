'use strict';
import { adoptCursor, clearCursors, getCursor, replaceCursor, storeCursorName, storeFrameGap } from './sync-cursor.js';
import { _replaceAirspaces, _resetAirspaceState } from './airspace-state.js';
import { _resetAlertsState } from './alerts-state.js';
import { setAirportSurfacePositions } from '../../airport-surface.js';
import { setFacilityTopology } from './facility-topology.js';
import { applyFrequencyDelta, getFrequencyRows, positionFrequenciesOf, replaceFrequencyRows } from './frequency-state.js';

// The stores split out of this file (DESK-SPLIT) keep their public names here, so importers read them from one place.
export { efspAirspaces, efspAirspaceEdits, applyEfspAirspaceDelta, getEfspAirspaceEdits, getEfspAirspace, getAllEfspAirspaces } from './airspace-state.js';
export { applyEfspAlerts, getAllEfspConflicts, conflictAlertsForTrack, isConflictSuppressed, conflictTag, conflictName } from './alerts-state.js';

// What the EFSP socket's snapshot leaves the client since state model stage 2 (Task 17): the Positions and who holds
// them, the Facility directory, the scope letters, who sees the airport surface, who "I" am, the airspaces and the
// station frequencies. The Strips, the flight data, the Bays, the Board cursors and the pending-Mutation replay went with
// the old Board; stage 3 builds the client on the flight wire (`flight-snapshot`, `flight-delta`).
//
// Plain module-level Maps, matching app.js's own style. An ES module: the browser and node:test both import it directly.

const efspPositions = new Map();  // positionId -> PositionStaffing

// crc-sync's docs/adr/0088 — facilityId -> { positionId -> the one character an ATC scope draws on a contact that
// Position owns }. Config, so it rides the snapshot only.
let efspPositionLetters = {};
let efspSelf = null; // { controllerId } from the snapshot (crc-sync docs/adr/0110): who "I" am in a Position's primary/observers

export function applyEfspSnapshot(msg) {
  efspPositions.clear();
  for (const p of msg.positions || []) efspPositions.set(p.positionId, p);
  // The Facility directory (DES-ROLES §4.7): a snapshot without it (a resync answer) leaves the one held.
  if (Array.isArray(msg.facilityTopology)) setFacilityTopology(msg.facilityTopology);
  clearCursors(); // a snapshot replaces every store position (named below)
  efspPositionLetters = msg.positionLetters || {};
  setAirportSurfacePositions(msg.airportSurfacePositions); // who sees the airport surface, per Facility (H162)
  if (msg.self) efspSelf = msg.self;
  // A snapshot after a reconnect can carry edits made while this window was away: log them against what it last held.
  _replaceAirspaces(msg.airspaces);
  replaceFrequencyRows(msg.frequencies, { state: msg.frequencyState, owners: msg.frequencyOwnersByFacility }); // crc-sync docs/adr/0131, 0171
  _adoptSnapshotStoreSyncs(msg);
}

// Store sync (crc-sync docs/adr/0106): a synced store counts changes with a seq inside one lifetime (epoch), a cursor
// `store:<key>` in sync-cursor.js. `key` is the snapshot key (also the heartbeat's and the resync's); `gapFromDeltas` is
// the server's declaration that a delta moves seq by exactly one change (crc-sync stores.js `sync`), so a jump from
// deltas alone is a lost delta. `replace` swaps that store's whole client state for a slice. The family's panel
// registers how it redraws after that (efsp-message-registry.js `registerEfspStoreRedraw`). Since stage 2 the airspaces
// are the one synced store (crc-sync stores.js STORE_SYNC).
export const STORE_SYNC = [
  { key: 'airspaces', seqKey: 'airspaceSeq', epochKey: 'airspaceEpoch', gapFromDeltas: true, replace: _replaceAirspaces },
];

function _adoptSnapshotStoreSyncs(msg) {
  for (const { key } of STORE_SYNC) {
    const seq = (msg.storeSeqs || {})[key];
    const epoch = (msg.storeEpochs || {})[key];
    if (Number.isFinite(seq) && epoch !== undefined) adoptCursor(storeCursorName(key), { seq, epoch });
  }
}

/** Where this client stands in one store: `{ seq, epoch }`, or null before a snapshot named it. */
export function getEfspStoreSync(key) { return getCursor(storeCursorName(key)); }

/**
 * Every store cursor a frame contradicts, by name (`store:<key>`): a delta from another store lifetime, or one that
 * skipped a seq. Ask BEFORE applying it. A store position is adopted here when the frame is the next one (`storeFrameGap`).
 * @returns {string[]} the cursor names to resync
 */
export function efspFrameGapsOf(msg) {
  const out = [];
  for (const d of STORE_SYNC) {
    if (storeFrameGap(storeCursorName(d.key), { seq: msg[d.seqKey], epoch: msg[d.epochKey], gapFromDeltas: d.gapFromDeltas })) out.push(storeCursorName(d.key));
  }
  return out;
}

/**
 * An efsp-resync-reply's `stores: { [key]: { seq, epoch, slice } }`: each named store's client state is replaced by its
 * slice and its position adopted. Returns the keys replaced, for the caller to redraw.
 */
export function applyEfspStoreSlices(stores) {
  const done = [];
  for (const d of STORE_SYNC) {
    const r = stores && stores[d.key];
    if (!r || !Number.isFinite(r.seq)) continue;
    d.replace(r.slice);
    replaceCursor(storeCursorName(d.key), { seq: r.seq, epoch: r.epoch });
    done.push(d.key);
  }
  return done;
}

/**
 * An efsp-frequency-delta (crc-sync docs/adr/0131, 0171): the Facility's frequency rows, and its Positions' `frequencies`
 * (where the snapshot carried those values), so every reader sees the new ones now. OTHER's delta (`facilityId` null)
 * names no Position.
 */
export function applyEfspFrequencyDelta(msg) {
  applyFrequencyDelta(msg);
  const facilityId = msg && msg.facilityId;
  if (!facilityId || !Array.isArray(msg.frequencies)) return;
  const byPosition = positionFrequenciesOf(getFrequencyRows(facilityId), facilityId);
  for (const [id, p] of efspPositions) {
    // A Position whose frequencies all went has none.
    if (p.facilityId === facilityId) efspPositions.set(id, { ...p, frequencies: byPosition[id] || [] });
  }
}

/**
 * An efsp-positions frame (crc-sync positions-wire.js): every Position of one Facility, whole, with who is Primary and
 * who observes. It replaces that Facility's Positions; the other Facilities' stay.
 */
export function applyEfspPositions(facilityId, list) {
  if (!facilityId || !Array.isArray(list)) return;
  for (const [id, p] of [...efspPositions]) if (p.facilityId === facilityId) efspPositions.delete(id);
  for (const p of list) efspPositions.set(p.positionId, p);
}

export function getEfspPosition(positionId) { return efspPositions.get(positionId) || null; }
export function getEfspSelf() { return efspSelf; }

export function getAllEfspPositions() { return [...efspPositions.values()]; }

/** The ATC-scope letter for a Position (docs/adr/0088), searched across Facilities; null when none is configured. */
export function getEfspPositionLetter(positionId) {
  for (const letters of Object.values(efspPositionLetters)) {
    if (letters && Object.prototype.hasOwnProperty.call(letters, positionId)) return letters[positionId];
  }
  return null;
}

// Test-only reset — this module holds top-level mutable state (matching app.js's own plain-globals style), so tests
// need a way to isolate runs.
export function _resetEfspStateForTest() {
  efspPositions.clear();
  _resetAlertsState();
  _resetAirspaceState();
  replaceFrequencyRows([]);
  clearCursors();
  efspPositionLetters = {};
  setAirportSurfacePositions({});
  setFacilityTopology(null); // no snapshot yet: the directory is empty and hasTopology() is false again
  efspSelf = null;
}
