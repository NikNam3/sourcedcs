'use strict';

const { boardDelta, liveStamped } = require('../frames');
const readScope = require('../../read-scope');
const { applyRelease } = require('../../release/apply');
const { releasesSnapshot, releaseDelta, filterReleaseDelta } = require('../../release/release-wire');

/**
 * Departure releases on request (docs/adr/0174): RequestRelease, AnswerRelease and SetReleaseMode. Its own dispatch path
 * for the reason MARSA's exists: a request is about a flight, not a Strip, and its tower and departure may sit in two
 * Facilities, so there is no Strip baseRev (an answer carries the REQUEST's rev) and no Strip-owner gate. The session
 * binding (docs/adr/0029) is "Primary somewhere"; who may do which op is decided inside, where it is audited
 * (release/ops/*.js).
 *
 * Skeleton deviations: the release delta rides its own slot (`release`, wire/slots.js); an answer's flight data rides a
 * Strip-less board delta on the primary slot (the flight's own Board), as MARSA's regime writes do; a successful op
 * re-states the NLA and release stamps it moved (`after`), as the runway-status family does.
 */
module.exports = {
  type: 'efsp-release-mutation',
  ackType: 'efsp-release-ack',
  deltaType: 'efsp-release-delta',
  replayKind: 'release',
  snapshotKey: 'releases',
  subject: (msg) => {
    const op = (msg.op && typeof msg.op === 'object') ? msg.op : {};
    return op.kind === 'SetReleaseMode' ? { airportIcao: op.airportIcao ?? null, runwayEnd: op.runwayEnd ?? null } : { flightDataId: op.flightDataId ?? null };
  },
  store: (ctx) => ctx.releaseStore,
  noStore: 'no release store',

  gate: 'primary-somewhere',
  notHolding: (msg) => `you are not Primary at ${msg.actingPositionId} — select it before acting on a release`,

  apply: (ctx, session, msg) => applyRelease(ctx, msg, session.controllerId),
  rememberId: (result, msg) => (msg.op && msg.op.flightDataId) || null,
  fromCached: (ctx, cached) => ({ ...cached, request: cached.id ? ctx.releaseStore.get(cached.id) : null }),
  // An answer or a switch moves the takeoff NLA and the `release` stamp of Strips the op never touched.
  after: (ctx) => { if (ctx.nlaStatusMonitor) ctx.nlaStatusMonitor.tick(); },
  ack: (result, ctx) => ({
    reason: result.reason, detail: result.detail, request: result.request || undefined,
    airfields: result.airfields || undefined, standing: result.standing || undefined,
    releaseSeq: ctx.releaseStore.currentSeq, releaseEpoch: ctx.releaseStore.epoch,
  }),
  broadcasts: (result, ctx) => {
    const out = { release: releaseDelta(ctx) };
    // The flight data an answer wrote, on the Board of each flight's departure (Strip-less: no Strip changed, its stamp
    // goes with the NLA sweep in `after`).
    const byFacility = new Map();
    for (const flightDataId of result.flightDataChanged || []) {
      const flightData = ctx.flightDataStore.getFlightData(flightDataId);
      const facilityId = _facilityOfFlight(ctx, flightDataId);
      if (!flightData || !facilityId) continue;
      if (!byFacility.has(facilityId)) byFacility.set(facilityId, []);
      byFacility.get(facilityId).push(flightData);
    }
    const primary = [...byFacility].map(([facilityId, list]) => boardDelta(ctx, ctx.boardStoreFor(facilityId), facilityId, { updated: [], gone: [] }, list));
    if (primary.length) out.primary = primary;
    return out;
  },

  snapshot: (ctx) => releasesSnapshot(ctx),

  /** What an owned session is sent of an efsp-release-delta (docs/adr/0080). */
  filter: (ctx, scope, msg) => filterReleaseDelta(msg, readScope.visibleFlightDataIdsOf(scope, liveStamped(ctx))),
};

/** The Facility of the flight's live Strip (the request's, when it has one). */
function _facilityOfFlight(ctx, flightDataId) {
  const request = ctx.releaseStore.get(flightDataId);
  if (request) return request.facilityId;
  for (const s of liveStamped(ctx)) if (s.flightDataId === flightDataId) return s.facilityId;
  return null;
}
