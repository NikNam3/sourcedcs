'use strict';
import { _resetAlertsState } from './alerts-state.js';
import { setAirportSurfacePositions } from '../../airport-surface.js';
import { setFacilityTopology } from './facility-topology.js';
import { setCoveredAt } from './signed-on-state.js';
import { setStereoRoutes } from './stereo-routes.js';
import { applyFrequencyDelta, getFrequencyRows, positionFrequenciesOf, replaceFrequencyRows } from './frequency-state.js';

// The stores split out of this file (DESK-SPLIT) keep their public names here, so importers read them from one place.
export { applyEfspAlerts, alertFlashMs, alertsOfKind, alertsForTrack, getAllEfspConflicts, conflictAlertsForTrack, isAlertSuppressed, conflictTag, conflictName } from './alerts-state.js';

// What the EFSP socket's snapshot leaves the client: the Positions and who holds them, the Facility directory, the scope letters,
// who sees the airport surface, who "I" am, and the station frequencies. The flights are panels/flight/flight-store.js's, the
// airspaces panels/airspace/airspace-store.js's.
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
  for (const f of new Set((msg.positions || []).map(p => p.facilityId))) setCoveredAt(f, msg.positions.filter(p => p.facilityId === f));
  // The Facility directory (DES-ROLES §4.7): a snapshot without it leaves the one held.
  if (Array.isArray(msg.facilityTopology)) setFacilityTopology(msg.facilityTopology);
  efspPositionLetters = msg.positionLetters || {};
  setAirportSurfacePositions(msg.airportSurfacePositions); // who sees the airport surface, per Facility (H162)
  if (msg.self) efspSelf = msg.self;
  replaceFrequencyRows(msg.frequencies, { state: msg.frequencyState, owners: msg.frequencyOwnersByFacility }); // crc-sync docs/adr/0131, 0171
  setStereoRoutes(msg.stereoRoutes); // crc-sync docs/wip/DES-STEREO.md §5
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
  setCoveredAt(facilityId, list);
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
  replaceFrequencyRows([]);
  efspPositionLetters = {};
  setAirportSurfacePositions({});
  setFacilityTopology(null); // no snapshot yet: the directory is empty and hasTopology() is false again
  efspSelf = null;
}
