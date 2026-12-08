'use strict';

// The frames of the kept EFSP families (STATE-MODEL-PLAN-S2 Task 14, P3): the airspace registry, the station frequencies,
// the Positions (sign-on), and the frames other wires build with the same envelope (the conflict-suppress ack, the
// radio relay's). The Board's frames are gone with the Board (the flight wire, src/flight-runtime/wire/frames.js, is
// the new model's). Pure: no require, nothing read.

// The envelope version on every frame; not the wire protocol (src/wire-protocol.js, docs/adr/0103). Stays 1.
const VERSION = 1;

/** An airspace registry delta (docs/adr/0098): the records changed, with the store's seq and epoch. */
function airspaceDelta(airspaceStore, records) {
  return {
    version: VERSION, type: 'efsp-airspace-delta',
    airspaceSeq: airspaceStore.currentSeq, airspaceEpoch: airspaceStore.epoch,
    airspaces: { updated: records.filter(Boolean) },
  };
}

/** One Facility's station frequency rows (docs/adr/0171); `facilityId` null is OTHER (no Facility owns them). */
function frequencyDelta(serviceFrequencies, facilityId) {
  return { version: VERSION, type: 'efsp-frequency-delta', facilityId, state: serviceFrequencies.state(), frequencies: serviceFrequencies.rowsFor(facilityId) };
}

/** Every Position of one Facility as the wire carries it (positions-wire.js builds the entries), whole each time. */
function positionsFrame(facilityId, positions) {
  return { version: VERSION, type: 'efsp-positions', facilityId, positions };
}

/** The answer to a sign-on (`efsp-set-positions`): what was signed on, or the refusal. */
function positionsAck(facilityId, { signedOn = [], monitoring = [], reason, detail } = {}) {
  return { version: VERSION, type: 'efsp-positions-ack', facilityId, signedOn, warnings: [], monitoring, ...(reason ? { reason, detail } : {}) };
}

/**
 * The answer to a controller's suppress or restore of one conflict alert (docs/adr/0145). The alert itself is not here: it
 * goes out in the next efsp-alerts, with `suppressedAt` the Positions of the receiving session where it is suppressed.
 */
function conflictSuppressAck(msg, result) {
  return {
    version: VERSION, type: 'efsp-conflict-suppress-ack', clientMutationId: msg.clientMutationId,
    conflictId: msg.conflictId, suppress: msg.suppress, ok: result.ok,
    ...(result.ok ? {} : { reason: result.reason, detail: result.detail }),
  };
}

/** The answer to a session's link groups (docs/adr/0160). The relay's state goes out in `radio-relay-status`. */
function linkGroupsAck(msg, result) {
  return {
    version: VERSION, type: 'radio-link-groups-ack', clientMutationId: msg.clientMutationId, ok: result.ok,
    ...(result.ok ? {} : { reason: result.reason, detail: result.detail }),
  };
}

/**
 * What the relay does for one session (docs/adr/0160), whole each time: the networks that include one of its channels,
 * whether crc-sync's relay is connected to SRS, and why not.
 */
function relayStatusFrame({ networks, connected, error }) {
  return { version: VERSION, type: 'radio-relay-status', networks, connected, ...(error ? { error } : {}) };
}

module.exports = { VERSION, airspaceDelta, frequencyDelta, positionsFrame, positionsAck, conflictSuppressAck, linkGroupsAck, relayStatusFrame };
