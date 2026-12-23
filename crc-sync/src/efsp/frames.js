'use strict';

// The `efsp-*` frames (STATE-MODEL-PLAN-S2 Task 14, P3): the station frequencies, the stereo routes, the
// Positions (sign-on), and the answers other wires build with the same envelope (the alert suppress and inhibit, the radio
// relay's). Every answer is src/wire/answer.js's shape: `ok`, and on a refusal `refusal: { code, detail }`.

const { VERSION, answerFrame, wireRefusal } = require('../wire/answer');

/** One Facility's station frequency rows (docs/adr/0171); `facilityId` null is OTHER (no Facility owns them). */
function frequencyDelta(serviceFrequencies, facilityId) {
  return { version: VERSION, type: 'efsp-frequency-delta', facilityId, state: serviceFrequencies.state(), frequencies: serviceFrequencies.rowsFor(facilityId) };
}

/** The stereo routes OPS may file (docs/wip/DES-STEREO.md §5), whole each time: the snapshot's `stereoRoutes` after a change. */
function stereoDelta(stereoRoutes) {
  return { version: VERSION, type: 'efsp-stereo-delta', stereoRoutes };
}

/** Every Position of one Facility as the wire carries it (positions-wire.js builds the entries), whole each time. */
function positionsFrame(facilityId, positions) {
  return { version: VERSION, type: 'efsp-positions', facilityId, positions };
}

/** The answer to a sign-on (`efsp-set-positions`): what was signed on, or the refusal (`{ refusal: CODE, detail }`). */
function positionsAck(facilityId, { signedOn = [], monitoring = [], refusal = null } = {}) {
  return { version: VERSION, type: 'efsp-positions-ack', facilityId, signedOn, warnings: [], monitoring, ok: !refusal,
    ...(refusal ? { refusal: wireRefusal(refusal) } : {}) };
}

/** The open asks for held Positions one session made or has to answer (positions/position-ask.js), whole each time. */
function positionAsksFrame(asks) {
  return { version: VERSION, type: 'efsp-position-asks', asks };
}

/**
 * The answer to a controller's suppress or restore of one alert (docs/adr/0145). The alert itself is not here: it goes
 * out in the next efsp-alerts, with `suppressedAt` the Positions of the receiving session where it is suppressed.
 */
function alertSuppressAck(msg, result) {
  return answerFrame('efsp-alert-suppress-ack', msg.clientMutationId, result, { alertId: msg.alertId, suppress: msg.suppress });
}

/**
 * The answer to the tower's runway safety inhibit (S4 Task 13): a target's (`what: 'TARGET'`, `trackId`) or the acting
 * Position's arrival alerts (`what: 'ARRIVALS'`). The state goes out in the next efsp-alerts.
 */
function alertInhibitAck(msg, result) {
  return answerFrame('efsp-alert-inhibit-ack', msg.clientMutationId, result, { what: msg.what, on: msg.on });
}

/** The answer to a session's link groups (docs/adr/0160). The relay's state goes out in `radio-relay-status`. */
function linkGroupsAck(msg, result) {
  return answerFrame('radio-link-groups-ack', msg.clientMutationId, result);
}

/**
 * What the relay does for one session (docs/adr/0160), whole each time: the networks that include one of its channels,
 * whether crc-sync's relay is connected to SRS, and why not.
 */
function relayStatusFrame({ networks, connected, error }) {
  return { version: VERSION, type: 'radio-relay-status', networks, connected, ...(error ? { error } : {}) };
}

module.exports = { VERSION, frequencyDelta, stereoDelta, positionsFrame, positionsAck, positionAsksFrame, alertSuppressAck, alertInhibitAck, linkGroupsAck, relayStatusFrame };
