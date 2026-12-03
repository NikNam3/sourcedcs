'use strict';

// The Board's plan system methods (DES-V26 §3.3, V26-PLAN-1 Task 4): a filed flight plan posts, amends, notes, retires
// and reshifts its own Strip. Posting is a server actor, never a controller: no acting Position, no permission check,
// no replay cache, no undo frame. Every write is one system entry (board/audit.js recordSystem) with `actorId 'system'`,
// a `reason` and the Strip's `before`/`after` (the traffic count reads them). Modelled on board-store.js's
// reassignPositionStrips and resetForMission. The decision of WHICH method to call is not here (plan-post/).
//
// Each method returns `{ ok, touched: Strip[], flightData: FlightData[] }`; a refusal adds `reason` and `detail` and
// touches nothing. Never throws for a refusal.

const { deepClone } = require('./strip-util');
const { WRITABLE_PATHS } = require('../flight-data-store');
const { PLAN_NOTES, PLAN_OWNED_STATES, SYSTEM_ACTOR, planVersionKeys, sameVersion } = require('../plan-ref');
const { DEPARTURE_STATES } = require('../authority/strip-types/departure');

// The states a DEPARTURE is still on the ground in (before DEPARTED): a plan reshifts only these.
const GROUND_STATES = Object.freeze(DEPARTURE_STATES.slice(0, DEPARTURE_STATES.indexOf('DEPARTED')));
const getPath = (obj, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
const clone = (v) => (v === undefined ? null : JSON.parse(JSON.stringify(v)));

const SYSTEM = SYSTEM_ACTOR;
const RETIRE_REASONS = Object.freeze(['PLAN_CANCELLED', 'PLAN_PURGED', 'PLAN_REROUTED']);
// A re-route's drop is marked on the planRef: that Strip no longer counts as the plan's posted one (plan-ref.js).
const REROUTED = 'PLAN_REROUTED';
const NOTE_REASON = { CHANGED: 'PLAN_AMENDED', CANCELLED: 'PLAN_CANCELLED' };

const refusal = (reason, detail) => ({ ok: false, reason, detail, touched: [], flightData: [] });
const nothing = () => ({ ok: true, touched: [], flightData: [] });

class PlanSystem {
  /**
   * @param {object} deps
   * @param {object} deps.rules the Board's rules (baysFor: a Position of this Facility has Bays here)
   * @param {object} deps.state BoardState
   * @param {object} deps.audit BoardAudit
   * @param {object} deps.flightDataStore
   * @param {(stripId:string, opts?:{unobserved?:boolean}) => void} deps.touch the kernel's recordTouch
   * @param {() => object} deps.stripOps StripOps, read late (run, retire)
   */
  constructor({ rules, state, audit, flightDataStore, touch, stripOps }) {
    this._rules = rules;
    this._state = state;
    this._audit = audit;
    this._fds = flightDataStore;
    this._touch = touch;
    this._stripOpsOf = stripOps;
  }

  /** A live Strip posted from a plan with its flight data, or a refusal. `states`: the states it must be in. */
  _posted(stripId, states = null) {
    const strip = this._state.strips.get(stripId);
    if (!strip || strip.state === 'DROPPED') return { refused: refusal('NOT_FOUND', 'no live Strip') };
    const fd = this._fds.getFlightData(strip.flightDataId);
    if (!fd || !fd.planRef || fd.planRef.stripId !== stripId) return { refused: refusal('VALIDATION_ERROR', 'this Strip was not posted from a plan') };
    if (states && !states.includes(strip.state)) return { refused: refusal('VALIDATION_ERROR', `a ${strip.state} Strip is the controller's, not its plan's`) };
    return { strip, fd };
  }

  /** A new DEPARTURE from a plan: CreateStrip's checks but permission, its code minted, `planRef.stripId` set. */
  postPlan({ positionId, bayId, rackId, initialState, seed, planRef }) {
    if (!planRef || typeof planRef !== 'object') return refusal('VALIDATION_ERROR', 'a posted Strip needs its planRef');
    // A Position of this Board's Facility has its Bays here (facility-bays.js, scoped to the Facility); another's has none.
    if (typeof positionId !== 'string' || !this._rules.baysFor(positionId).length) {
      return refusal('VALIDATION_ERROR', `${String(positionId)} is not a Position of ${this._rules.facilityId}`);
    }
    const op = { kind: 'CreateStrip', stripType: 'DEPARTURE', bayId, rackId, initialState, flightData: seed };
    const r = this._stripOpsOf().run('CreateStrip', null, op, { actingPositionId: positionId, by: SYSTEM, system: { planRef } });
    if (!r.ok) return refusal(r.reason, r.detail);
    const { strip } = r;
    this._fds.setPlanRef(strip.flightDataId, { stripId: strip.stripId });
    this._audit.recordSystem('PlanPost', strip, { before: null, after: deepClone(strip), reason: 'PLAN_POSTED', planId: planRef.planId ?? null });
    return { ok: true, touched: [strip], flightData: [this._fds.getFlightData(strip.flightDataId)], ...(r.warnings ? { warnings: r.warnings } : {}) };
  }

  /**
   * The plan was amended: writes only `changes` (writable flight data paths), as COMPUTER_GENERATED, and stores the new
   * `planRef` (its stripId, pinned and lastEditWall are kept). A pinned plan writes no field. PROPOSED or
   * PENDING_CLEARANCE only. A value a path refuses is skipped and listed in `refused`.
   */
  amendPlan(stripId, changes, planRef) {
    const p = this._posted(stripId, PLAN_OWNED_STATES);
    if (p.refused) return p.refused;
    const entries = Object.entries(changes || {});
    const bad = entries.map(([path]) => path).filter(path => !WRITABLE_PATHS.has(path));
    if (bad.length) return refusal('VALIDATION_ERROR', `not writable by a plan: ${bad.join(', ')}`);
    const { strip, fd } = p;
    const written = [];
    const refused = [];
    // The entry's before/after are the flight data's values at the written paths (the Strip itself does not change).
    const before = {};
    const after = {};
    if (!fd.planRef.pinned) {
      for (const [path, value] of entries) {
        const was = clone(getPath(fd, path));
        const w = this._fds.setField(fd.flightDataId, path, value, { by: SYSTEM, provenance: 'COMPUTER_GENERATED' });
        if (!w.ok) { refused.push({ path, reason: w.reason, detail: w.detail }); continue; }
        written.push(path);
        before[path] = was;
        after[path] = clone(getPath(fd, path));
      }
    }
    // The plan's own keys only: the link (stripId) and the controller's pin (pinned, lastEditWall) are the Board's.
    const patch = planRef ? Object.fromEntries(['planId', 'aircraftId', 'realDepUtc'].filter(k => planRef[k] !== undefined).map(k => [k, planRef[k]])) : {};
    const ref = Object.keys(patch).length ? this._fds.setPlanRef(fd.flightDataId, patch) : null;
    if (!written.length && !(ref && ref.changed)) return { ...nothing(), ...(refused.length ? { refused } : {}) };
    // The Strip itself is unchanged (the fields are the flight data's), so its rev stays (docs/wip/SERVER-BUGS.md, B6).
    this._touch(strip.stripId, { unobserved: true });
    if (written.length) {
      this._audit.recordSystem('PlanAmend', strip, {
        before, after, reason: 'PLAN_AMENDED', planId: fd.planRef.planId, paths: written,
        ...(refused.length ? { refused } : {}),
      });
    }
    return { ok: true, touched: [strip], flightData: [fd], ...(refused.length ? { refused } : {}) };
  }

  /**
   * The Strip's plan note: 'CHANGED', 'CANCELLED' or null (DES-V26 §3.3's needs-attention once the Strip is cleared), and
   * `version`, the plan version it is raised for (`planRef.noted`, plan-post/plan-version.js), which a controller's
   * Block edit acknowledges. The same note for a newer version moves only the version (the Strip's rev stays).
   */
  setPlanNote(stripId, note, version = null) {
    if (note !== null && !PLAN_NOTES.includes(note)) return refusal('VALIDATION_ERROR', `no plan note ${String(note)}`);
    const p = this._posted(stripId);
    if (p.refused) return p.refused;
    const { strip, fd } = p;
    const noted = note !== null && version ? planVersionKeys(version) : null;
    const versionMoves = noted !== null && !sameVersion(fd.planRef.noted, noted);
    if (versionMoves) this._fds.setPlanRef(fd.flightDataId, { noted });
    if ((strip.planNote ?? null) === note) {
      if (!versionMoves) return nothing();
      this._touch(strip.stripId, { unobserved: true });
      return { ok: true, touched: [strip], flightData: [fd] };
    }
    const before = deepClone(strip);
    strip.planNote = note;
    this._state.bump(strip, SYSTEM);
    this._audit.recordSystem('PlanNote', strip, { before, after: deepClone(strip), reason: NOTE_REASON[note] || 'PLAN_AMENDED', planId: fd.planRef.planId });
    return { ok: true, touched: [strip], flightData: [fd] };
  }

  /**
   * The plan was cancelled, its Strip purged, or the plan moved to another Facility (PLAN_REROUTED, which stamps
   * `planRef.rerouted`): DROPPED through `retire`, like the mission reset. PROPOSED or PENDING_CLEARANCE only.
   */
  retireForPlan(stripId, reason) {
    if (!RETIRE_REASONS.includes(reason)) return refusal('VALIDATION_ERROR', `a plan retires its Strip for ${RETIRE_REASONS.join(' or ')}, not ${String(reason)}`);
    const p = this._posted(stripId, PLAN_OWNED_STATES);
    if (p.refused) return p.refused;
    const { strip, fd } = p;
    const before = deepClone(strip);
    const r = this._stripOpsOf().retire(strip, SYSTEM, { force: true });
    if (!r.ok) return refusal(r.reason, r.detail);
    if (reason === REROUTED) this._fds.setPlanRef(fd.flightDataId, { rerouted: true });
    this._audit.recordSystem('PlanRetire', strip, { before, after: deepClone(strip), reason, planId: fd.planRef.planId });
    // retire's whole answer: the peer Strip a link ended (another Facility's Board, `peerFacilityId`), the flight data
    // MARSA wrote back, and its warnings.
    const flightData = [this._fds.getFlightData(strip.flightDataId) || fd];
    for (const f of r.flightDataList || []) if (f && !flightData.some(x => x.flightDataId === f.flightDataId)) flightData.push(f);
    return {
      ok: true, touched: r.peerStrip ? [strip, r.peerStrip] : [strip], flightData,
      ...(r.peerFacilityId ? { peerFacilityId: r.peerFacilityId } : {}),
      ...(r.marsaChanged ? { marsaChanged: r.marsaChanged } : {}),
      ...(r.carrierChanged ? { carrierChanged: r.carrierChanged } : {}),
      ...(r.warnings ? { warnings: r.warnings } : {}),
    };
  }

  /**
   * The plan's departure in mission time moved (the mission/wall offset changed): derived, so no undo history and the
   * Strip's rev stays. A pinned plan, an aircraft that took off (takeoff stamped, or DEPARTED or later), or an unchanged
   * time writes nothing.
   */
  reshiftPlan(stripId, missionMs) {
    if (!Number.isFinite(missionMs)) return refusal('VALIDATION_ERROR', 'a reshift is to mission ms');
    const p = this._posted(stripId);
    if (p.refused) return p.refused;
    const { strip, fd } = p;
    if (fd.planRef.pinned) return nothing();
    if ((fd.timeInputs && fd.timeInputs.takeoffStampedUtc != null) || !GROUND_STATES.includes(strip.state)) return nothing();
    const from = fd.timeInputs ? fd.timeInputs.flightPlanDepartureUtc ?? null : null;
    const w = this._fds.setPlanDeparture(fd.flightDataId, missionMs);
    if (!w.ok) return refusal(w.reason, w.detail);
    if (!w.changed) return nothing();
    const before = deepClone(strip);
    this._touch(strip.stripId, { unobserved: true });
    this._audit.recordSystem('PlanReshift', strip, { before, after: deepClone(strip), reason: 'PLAN_RESHIFT', planId: fd.planRef.planId, flightPlanDepartureUtc: { from, to: missionMs } });
    return { ok: true, touched: [strip], flightData: [fd] };
  }
}

module.exports = { PlanSystem, RETIRE_REASONS };
