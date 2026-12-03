'use strict';

const crypto = require('crypto');
const { newFlags } = require('../strip-util');
const { warn } = require('../../warnings');
const { atoFlightForLaunch } = require('../../carrier/ato-bind');
const { isCarrierStrip } = require('../../carrier/strip-types');
const { prepareCarrierSeed } = require('../../carrier/create-seed');
const authority = require('../../authority');
const { withoutPlanKeys } = require('../../plan-ref');

/**
 * `system` (DES-V26 §3.3, BoardStore#postPlan only): `{ planRef }`. A plan posting is not a controller: the permission
 * checks are skipped, `planRef` and the seed's mission-time `flightPlanDepartureUtc` are kept, the Strip gets `planNote`.
 * Without it, a client seed's `planRef` and `flightPlanDepartureUtc` are stripped.
 */
function _applyCreateStrip(ctx, op, actingPositionId, by, { fromTrack = false, system = null } = {}) {
  if (!system && op.flightData) op = { ...op, flightData: withoutPlanKeys(op.flightData) };
  // A Strip in a Bay this Facility does not have is invisible on every
  // Board — every read path goes through a Bay — while still holding a
  // beacon code. Cheaper to refuse than to hunt for later.
  const bayCheck = ctx.placement.requireKnownBay(op.bayId, undefined, op.rackId);
  if (bayCheck) return bayCheck;
  // docs/adr/0171: nor on an SFA Rack that has no frequency (a new Strip is on no Rack yet).
  const noFrequency = ctx.placement.sfaRackRefusal(op.bayId, op.rackId, null);
  if (noFrequency) return { ok: false, reason: noFrequency.reason, detail: noFrequency.detail };
  const stripType = op.stripType || 'DEPARTURE';
  if (!ctx.rules.isValidStripType(stripType)) {
    return { ok: false, reason: 'VALIDATION_ERROR', detail: `unknown strip type: ${stripType}` };
  }
  // Strip-type-scoped CreateStrip (OPS/DEPARTURE: guide §4.1 rule 3; AP/ARRIVAL: docs/adr/0008) — a
  // SECOND permission check beyond the coarse canMutate('CreateStrip')
  // gate already applied in `StripOps#dispatch`: OPS may only originate DEPARTURE,
  // AP may only originate ARRIVAL. Checked before touching flightDataStore so
  // a denied CreateStrip has no side effects.
  // docs/adr/0146: a VFR strip is made only by tagging its track (StartFlightFollowing, which checks who may), never typed
  // up from nothing; that op runs this one with `fromTrack`.
  const family = authority.stripTypeFamily(stripType);
  if (family && family.anyBay) {
    if (!fromTrack) return { ok: false, reason: 'VALIDATION_ERROR', detail: `a ${stripType} strip is started from its track` };
  } else if (!system && !ctx.rules.canCreateStripType(actingPositionId, stripType)) {
    return { ok: false, reason: 'PERMISSION_DENIED' };
  }
  // A Bay that implies a state (guide §3.5 rule 4) starts the Strip in it when the strip type has that state. A client's
  // `initialState` is checked against both before anything is minted: a state this strip type does not have, or one the
  // target Bay contradicts, is refused, never stored (a DEPARTURE "IN_STACK", or "CLEARED" in CD's Pending Clearance Bay).
  const bayState = ctx.rules.bayImpliesState(op.bayId);
  const impliedState = bayState && ctx.rules.isValidState(bayState, stripType) ? bayState : null;
  if (op.initialState !== undefined && op.initialState !== null) {
    if (typeof op.initialState !== 'string' || !ctx.rules.isValidState(op.initialState, stripType)) {
      return { ok: false, reason: 'VALIDATION_ERROR', detail: `a ${stripType} Strip has no state ${String(op.initialState)}` };
    }
    if (impliedState && op.initialState !== impliedState) {
      return { ok: false, reason: 'VALIDATION_ERROR', detail: `${op.bayId} holds ${impliedState} Strips, not ${op.initialState}` };
    }
  }
  // docs/adr/0155: a strip type whose Strips are made by the owner of their first state (MARSHAL: PriFly the launch, the
  // Marshal the recovery).
  if (!system && family && family.creatorOwnsInitialState) {
    const startState = op.initialState || impliedState || ctx.initialStateFor(stripType);
    if (!authority.stateOwners(stripType, startState).includes(ctx.rules.roleOf(actingPositionId))) { // owners are roles (DES-ROLES §4.2)
      return { ok: false, reason: 'PERMISSION_DENIED', detail: `${actingPositionId} does not create a ${stripType} Strip in ${startState}` };
    }
  }

  // BIND, rather than originate (docs/adr/0054). `op.flightDataId` attaches this
  // new Strip to a flight that already exists instead of minting a fresh
  // flight data — which is how a mission line comes to be the SAME flight as the
  // ATC Strip, at tasking time, long before any TOFI.
  //
  // A field on this op rather than an op of its own: every gate above
  // (known Bay, valid strip type, canCreateStripType) and everything below
  // (cid, orderKey, the Strip literal) applies identically, and ADR 0023's
  // precedent is that ARRIVAL Strips already originate "both ways" through
  // this one op. It also keeps the reverse direction free — WP7's ATO-first
  // case is this same op with a different strip type and acting Position.
  let created;
  const carrierStrip = isCarrierStrip({ stripType });
  const newFlight = (op.flightDataId === undefined || op.flightDataId === null) && op.flightData;
  // docs/adr/0156: a carrier Strip is made by its side number; its carrier fields are checked here, before anything is minted.
  let carrierFields = [];
  let carrierCode = null;
  if (carrierStrip && newFlight) {
    const prep = prepareCarrierSeed(stripType, op.flightData, ctx.rules.carrierCase());
    if (!prep.ok) return { ok: false, reason: prep.reason, detail: prep.detail };
    carrierFields = prep.fields;
    carrierCode = prep.beaconCode;
    op = { ...op, flightData: prep.seed };
  }
  // docs/adr/0109: a carrier Strip typed with a callsign meets its ATO mission line when exactly one
  // waits for it, as OPS's ATO-first picker does for a land departure.
  let atoBound = null;
  if (carrierStrip && newFlight && op.flightData.callsign) {
    atoBound = atoFlightForLaunch(ctx, op.flightData);
    if (atoBound) op = { ...op, flightData: undefined, flightDataId: atoBound.flightDataId };
  }
  if (op.flightDataId !== undefined && op.flightDataId !== null) {
    if (op.flightData) {
      return { ok: false, reason: 'VALIDATION_ERROR', detail: 'CreateStrip takes either flightData (a new flight) or flightDataId (an existing one), not both' };
    }
    const bound = ctx.flightDataStore.getFlightData(op.flightDataId);
    // Same reason code and wording receiveTofiProposal already uses, so
    // both binding paths fail identically.
    if (!bound) return { ok: false, reason: 'NOT_FOUND', detail: 'referenced flight data not found' };

    // Scanned LOCALLY, not through rules.liveStripsForFlightData — that one is
    // global and strip-type-blind, and the 5 ATC<->ATC primitives legitimately put
    // same-strip-type Strips for one flight data on two Boards (docs/adr/0013). Within ONE
    // Board, two same-strip-type Strips on one flight data is §3.6's duplicate
    // origination. Strip-type-agnostic rather than MISSION-specific, so the
    // ATO-first direction reuses this unchanged.
    const clash = [...ctx.state.strips.values()].find(
      s => s.flightDataId === op.flightDataId && s.stripType === stripType && s.state !== 'DROPPED');
    if (clash) {
      return {
        ok: false, reason: 'VALIDATION_ERROR',
        detail: `${bound.identity.callsign} already has a live ${stripType} Strip at ${clash.ownerPositionId}`,
      };
    }
    // No createFlightData, so NO BEACON CODE IS MINTED: the mission line shares the
    // flight's Mode 3/A, which is guide §9.8's own "bridge field" and the
    // strongest argument for a shared flightDataId over copying fields across.
    created = { ok: true, flightData: bound };
    // docs/adr/0074: the recovery Strip binds to the flight whose launch Strip
    // was dropped, and that drop released the flight's squawk once no Strip
    // referenced it. Re-claim it, or the next CreateStrip is handed a code a
    // live aircraft is squawking (D23: reacquireFlightData never steals a code another
    // flight took in the meantime, and is a no-op for a flight still holding it).
    if (ctx.flightDataStore.reacquireFlightData) ctx.flightDataStore.reacquireFlightData(op.flightDataId);
  } else {
    created = ctx.flightDataStore.createFlightData(op.flightData, { by, callsignOptional: carrierStrip, ...(system ? { system: true, planRef: system.planRef } : {}) });
  }
  if (!created.ok) return { ok: false, reason: created.reason, detail: created.detail };
  for (const [field, value] of carrierFields) ctx.flightDataStore.setCarrier(created.flightData.flightDataId, field, value, { by });
  let codeWarning = null;
  if (carrierCode) {
    const r = ctx.flightDataStore.setBeaconAssigned(created.flightData.flightDataId, carrierCode, { by });
    if (!r.ok) {
      const why = r.reason === 'CODE_IN_USE' ? `${r.detail} has it` : (r.detail || r.reason); // V26-PLAN-1 Task 2b: name the holder
      codeWarning = warn('CODE_NOT_SET', `squawk ${carrierCode} not set (${why}): the flight keeps ${created.flightData.identity.beaconAssigned}`);
    }
  }
  if (carrierFields.length || carrierCode) created = { ...created, flightData: ctx.flightDataStore.getFlightData(created.flightData.flightDataId) };

  const stripId = crypto.randomUUID();
  const rackStrips = ctx.state.rack(op.bayId, op.rackId);
  const afterStripId = op.afterStripId !== undefined
    ? op.afterStripId
    : (rackStrips.length ? rackStrips[rackStrips.length - 1].stripId : null);
  const orderKey = ctx.placement.resolveOrderKey(op.bayId, op.rackId, afterStripId, op.beforeStripId || null, null);

  const now = ctx.clock.now();
  const strip = {
    stripId,
    cid: ctx.state.nextCid(),
    flightDataId: created.flightData.flightDataId,
    rev: 1,
    stripType,
    // docs/adr/0023 bug fix — this used to be a raw `stripType === 'ARRIVAL' ?
    // 'INBOUND' : 'PROPOSED'` binary, which silently gave a new
    // OVERFLIGHT Strip the invalid state 'PROPOSED' (a DEPARTURE-only
    // state, not even in OVERFLIGHT_STATE_SET) since no caller passes
    // op.initialState explicitly. A small per-strip-type table, not a wider
    // rules-injection — the Board only ever needs each strip type's own
    // starting state, never the full STATES_BY_STRIP_TYPE list nla.js owns.
    // A Bay that implies a state (guide §3.5 rule 4) starts the Strip in it when the strip type has that state: a
    // Strip created in CD's Pending Clearance Bay is PENDING_CLEARANCE, never a PROPOSED only OPS could move (H164).
    state: op.initialState || impliedState || ctx.initialStateFor(stripType) || 'PROPOSED',
    ownerPositionId: actingPositionId,
    bayId: op.bayId,
    rackId: op.rackId,
    orderKey,
    annotations: {},
    flags: newFlags(),
    // No `correlation` field. The inert `{ state: 'UNCORRELATED' }` hook that
    // used to sit here was keyed wrongly: one flight data legitimately has several
    // Strips (per-Facility replicas, docs/adr/0013; a TOFI MISSION Strip;
    // ConvertToArrival keeping one stripId across a strip-type change), so a
    // per-Strip correlation lets two replicas hold different answers to
    // "which contact is this airframe" — and two answers to an identity
    // question IS the defect class §6.6 exists to prevent. The correlation
    // is keyed by flightDataId in correlation-store.js (docs/adr/0045), and the
    // client joins on flightDataId to render it.
    coordination: null, // hook (docs/adr/0015) — set by board/coordination.js's _applyCoordinationPropose/receiveCoordinationProposal once this Strip is party to a cross-Facility exchange
    tofiCoordination: null, // TOFI hook — set by board/tofi.js's _applyTofiPropose/receiveTofiProposal once this Strip is party to a TOFI exchange
    airspaceEntry: null, // the RANGE slice — set by board/ops/approve-airspace-entry.js's _applyApproveAirspaceEntry while this flight is working an airspace
    previousLeg: null,   // set by ConvertToArrival — the departure leg's archived annotations
    createdAt: now, updatedAt: now, updatedBy: by || null,
    ...(system ? { planNote: null } : {}), // DES-V26 §3.3: only a posted Strip carries the plan's note
  };
  ctx.state.insert(strip);
  // docs/adr/0074: a recovery check-in (a CV_RECOVERY Strip at STACK) joins the
  // Marshal stack at the next free slot. The Marshal re-sequences with one
  // Move; a full stack is a warning, not a refusal of the check-in.
  let warnings;
  if (atoBound) {
    const msn = (atoBound.ato && atoBound.ato.missionNumber) || (atoBound.mission && atoBound.mission.missionNumber) || '?';
    warnings = [warn('BOUND_TO_ATO', `${atoBound.identity.callsign} launches against its ATO mission ${msn}`)];
  }
  let carrierChanged;
  if (stripType === 'CV_RECOVERY' && strip.state === 'STACK') {
    const a = ctx.rules.carrierAppendFlight(strip.flightDataId, { by, actingPositionId });
    if (a && a.ok === false) warnings = [...(warnings || []), warn('NOT_IN_MARSHAL_STACK', `not in the Marshal stack: ${a.detail || a.reason}`)];
    else if (a && a.changed && a.changed.length) carrierChanged = true;
  }
  if (codeWarning) warnings = [...(warnings || []), codeWarning];
  // docs/adr/0156: a carrier Strip made from a contact on the CARRIER MAP is bound to it at once (ADR 0142 rung 1).
  let correlationChanged;
  if (carrierStrip && typeof op.trackId === 'string' && op.trackId) {
    const c = ctx.rules.bindTrackOnStart(strip.flightDataId, op.trackId, { actingPositionId, by, note: 'carrier check-in' });
    if (c) correlationChanged = [c];
  }
  return { ok: true, strip, flightData: created.flightData, warnings, carrierChanged, ...(correlationChanged ? { correlationChanged } : {}) };
}

module.exports = {
  kind: 'CreateStrip',
  undo: 'none', // docs/adr/0100 §1: creating a Strip is not undone (drop it)
  apply: (ctx, strip, op, meta) => _applyCreateStrip(ctx, op, meta.actingPositionId, meta.by, { fromTrack: meta.fromTrack === true, system: meta.system || null }),
};
