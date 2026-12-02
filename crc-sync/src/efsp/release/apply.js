'use strict';

// The release ops' door (docs/adr/0174, DES-RELEASE-2 §3.2, §3.4): one op per file in release/ops/, run through the
// release store's backstop and audit line (release-store.js `guarded`). The helpers here are what more than one op reads:
// the flight's departure on the ground and the snapshot of it a request carries.

const { ON_THE_GROUND } = require('./release-for');
const requestRelease = require('./ops/request-release');
const answerRelease = require('./ops/answer-release');
const setReleaseMode = require('./ops/set-release-mode');

const OPS = { RequestRelease: requestRelease, AnswerRelease: answerRelease, SetReleaseMode: setReleaseMode };

/** The flight's DEPARTURE Strip on the ground, on whichever Board holds it: `{ facilityId, strip }`, or null. */
function groundDepartureOf(ctx, flightDataId) {
  if (!flightDataId) return null;
  for (const facilityId of ctx.facilityConfig.getFacilityIds()) {
    const board = ctx.boardStoreFor(facilityId);
    if (!board) continue;
    const strip = board.getAll().find(s => s.flightDataId === flightDataId && s.stripType === 'DEPARTURE' && ON_THE_GROUND.has(s.state));
    if (strip) return { facilityId, strip };
  }
  return null;
}

/** What departure's card shows of the flight, taken when the request opens (§4: no cross-Facility read of the flight data later). */
function flightSnapshot(ctx, flightData) {
  const identity = (flightData && flightData.identity) || {};
  const filed = (flightData && flightData.filed) || {};
  const stereo = filed.stereoRouteName && ctx.stereoRoutes ? ctx.stereoRoutes.resolveStereoRoute(filed.stereoRouteName) : null;
  return {
    acid: identity.callsign || null, aircraftType: identity.aircraftType || null, flightSize: identity.flightSize ?? null,
    stereoRouteName: filed.stereoRouteName || '', requestedAltitude: filed.requestedAltitude || '',
    initialAltitude: (stereo && stereo.requestedAltitude) || null,
  };
}

/** The request record a ground departure opens (the runway end and the release Positions as they are now). */
function requestFor(ctx, { facilityId, strip }, { requestedBy, auto }) {
  const flightData = ctx.flightDataStore.getFlightData(strip.flightDataId);
  const airfield = ctx.releasePositions.airfieldOf(facilityId);
  const runwayView = ctx.runwayStatusStore ? ctx.runwayStatusStore.statusView(facilityId) : null;
  return {
    flightDataId: strip.flightDataId, stripId: strip.stripId, facilityId, requestedBy, auto,
    airportIcao: airfield ? airfield.airportIcao : null, runwayEnd: ctx.release.runwayEndOf(strip, flightData, runwayView),
    releasePositions: ctx.releasePositions.releasePositionsOfStrip(facilityId, strip), flight: flightSnapshot(ctx, flightData),
  };
}

/** The release a ground departure has right now (release-for.js), from the facade's context. */
function releaseNow(ctx, { facilityId, strip }) {
  const flightData = ctx.flightDataStore.getFlightData(strip.flightDataId);
  const runwayView = ctx.runwayStatusStore ? ctx.runwayStatusStore.statusView(facilityId) : null;
  return ctx.release.releaseFor(facilityId, strip, flightData, ctx.clock.now(), runwayView);
}

/**
 * One release Mutation. @param {{clientMutationId, actingPositionId, baseRev?, op}} msg
 * @returns {{ok:boolean, reason?, detail?, request?, airfields?, flightDataChanged?: string[], partial?}}
 */
function applyRelease(ctx, msg, by) {
  const op = msg.op && typeof msg.op === 'object' ? msg.op : {};
  const mutation = { clientMutationId: msg.clientMutationId, op };
  return ctx.releaseStore.guarded(mutation, { actingPositionId: msg.actingPositionId, by }, () => {
    const run = OPS[op.kind];
    if (!run) return { ok: false, reason: 'VALIDATION_ERROR', detail: `unknown release op ${JSON.stringify(op.kind)}` };
    return run(ctx, { actingPositionId: msg.actingPositionId, baseRev: msg.baseRev, op, by }, { groundDepartureOf, requestFor, releaseNow });
  });
}

const RELEASE_OP_KINDS = Object.freeze(Object.keys(OPS));

module.exports = { applyRelease, groundDepartureOf, flightSnapshot, requestFor, releaseNow, RELEASE_OP_KINDS };
