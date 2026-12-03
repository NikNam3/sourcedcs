'use strict';

// Placement (docs/adr/0095): where a Strip goes. The order keys inside a Rack (fractional keys, the rebalance) and the
// Bays (strip-type Bays, Bay-implied state, capacity, the Bay a new owner gets, the rack a system move picks). The
// BoardStore facade (board-store.js) and the ops in board/ops/ call these methods.
//
// Injected callbacks: `touch` is the kernel's `recordTouch` (board/board-state.js; `observeTouches` sees every call,
// which is how tools/soak/host-core.js watches them). `rebalanceRack` is late-bound to the facade's `_rebalanceRack`
// (the soak host wraps it by name, so the call must go through it). `rejectedReplicaRefusal` is `StripOps#rejectedReplicaRefusal`
// (board/strip-ops.js).

const { alsoHandoffInto } = require('../nla-also');
const { keyBetween, rebalance, needsRebalance } = require('../order-key');
const { runwayRackFor } = require('../runway-status');
const authority = require('../authority');
const { isFiledPlans, isComponentView } = require('../bay-kinds');

/** docs/adr/0146: a strip type that sits in any Bay of its owner (VFR), whose Bays imply nothing for it. */
function sitsAnywhere(strip) {
  const family = strip ? authority.stripTypeFamily(strip.stripType) : null;
  return !!(family && family.anyBay);
}

class Placement {
  /**
   * @param {object} deps
   * @param {import('./board-state').BoardState} deps.state
   * @param {object} deps.rules the Board's rules
   * @param {{now: () => number}} deps.clock the mission clock
   * @param {import('../flight-data-store').FlightDataStore} deps.flightDataStore
   * @param {(stripId: string) => void} deps.touch
   * @param {(bayId: string, rackId: string, excludeStripId: string|null) => void} deps.rebalanceRack
   * @param {(strip: object, toState: string) => object|null} deps.rejectedReplicaRefusal
   */
  constructor({ rules, state, clock, flightDataStore, touch, rebalanceRack, rejectedReplicaRefusal }) {
    this._state = state;
    this._rules = rules;
    this._clock = clock;
    this._flightDataStore = flightDataStore;
    this._touch = touch;
    this._rebalanceRack = rebalanceRack;
    this._rejectedReplicaRefusal = rejectedReplicaRefusal;
  }

  // ── orderKey resolution ──────────────────────────────────────────────────

  resolveOrderKey(bayId, rackId, afterStripId, beforeStripId, excludeStripId) {
    const rackStrips = this._state.rack(bayId, rackId).filter(s => s.stripId !== excludeStripId);
    const findKey = (id) => (id ? (rackStrips.find(s => s.stripId === id) || {}).orderKey ?? null : null);
    let key;
    try {
      key = keyBetween(findKey(afterStripId), findKey(beforeStripId));
    } catch (err) {
      if (err.code !== 'ORDER_KEY_EXHAUSTED') throw err;
      return this.keyAfterRebalance(bayId, rackId, afterStripId, beforeStripId, excludeStripId);
    }
    // The proactive rebalance (docs/adr/0081, L6's F8). Same-slot inserts
    // grow a key by about half a character each, without bound, and nothing
    // ever called needsRebalance — keys reached 183 characters in 400 drags.
    // Once a new key passes REBALANCE_KEY_LENGTH the Rack is re-keyed and the
    // key recomputed between the neighbours' fresh keys, inside this same
    // Board event: the re-keyed Strips are touched, so they leave in this
    // Mutation's broadcast (drainTouched) like every other change it made.
    if (needsRebalance([key])) return this.keyAfterRebalance(bayId, rackId, afterStripId, beforeStripId, excludeStripId);
    return key;
  }

  /** Rebalances the Rack, then resolves the key between the named neighbours' fresh keys. */
  keyAfterRebalance(bayId, rackId, afterStripId, beforeStripId, excludeStripId) {
    this._rebalanceRack(bayId, rackId, excludeStripId);
    const refreshed = this._state.rack(bayId, rackId).filter(s => s.stripId !== excludeStripId);
    const findKey2 = (id) => (id ? (refreshed.find(s => s.stripId === id) || {}).orderKey ?? null : null);
    let a = findKey2(afterStripId);
    let b = findKey2(beforeStripId);
    // The ONLY way this retry can still fail after a rebalance (which
    // guarantees every Strip in the Rack gets a fresh, distinct key) is
    // a > b — which can genuinely happen when afterStripId/beforeStripId
    // were bounding two Strips that had COLLIDING keys before the
    // rebalance (order-key.js's jitter tolerance): rebalance() preserves
    // the Rack's own tie-broken order (by stripId), which can come out
    // opposite to whatever the caller's after/before labels assumed.
    // The caller's real intent — "insert between these two specific
    // Strips" — doesn't actually depend on which one is labelled
    // "after" vs "before" once already in this recovery path, so
    // normalize direction here rather than let a second, unrecoverable
    // throw reach applyMutation's catch-all and reject a perfectly
    // resolvable Mutation.
    if (a !== null && b !== null && a > b) { [a, b] = [b, a]; }
    return keyBetween(a, b);
  }

  /** Rebalances one Rack — MUST run as one atomic Board event, never mid-drag (guide §5.4). */
  rebalanceRack(bayId, rackId, excludeStripId) {
    const ordered = this._state.rack(bayId, rackId).filter(s => s.stripId !== excludeStripId);
    const fresh = rebalance(ordered.map(s => s.stripId));
    for (const s of ordered) {
      s.orderKey = fresh.get(s.stripId);
      s.rev += 1;
      this._touch(s.stripId, { unobserved: true }); // never a change to an undo (docs/adr/0100 §4)
    }
  }

  /**
   * Where a Strip sits now, for an undo's before-image (docs/adr/0100 §3): its Bay, its Rack and the Strip just
   * before it (null: it is first). A raw order key is never restored; the predecessor is.
   */
  placementOf(strip) {
    const rack = this._state.rack(strip.bayId, strip.rackId).filter(s => s.stripId !== strip.stripId);
    let afterStripId = null;
    for (const s of rack) {
      if (s.orderKey < strip.orderKey || (s.orderKey === strip.orderKey && s.stripId < strip.stripId)) afterStripId = s.stripId;
      else break;
    }
    return { bayId: strip.bayId, rackId: strip.rackId, afterStripId };
  }

  /**
   * Puts a Strip an undo restores back in its recorded Bay and Rack, directly after the Strip that preceded it at
   * action time, or first when that one has left the Rack (docs/adr/0100 §3). A key exhaustion rebalances the Rack
   * like any insert (placement-only touches).
   */
  restorePlacement(strip, { bayId, rackId, afterStripId }) {
    strip.bayId = bayId;
    strip.rackId = rackId;
    const rack = this._state.rack(bayId, rackId).filter(s => s.stripId !== strip.stripId);
    const i = afterStripId ? rack.findIndex(s => s.stripId === afterStripId) : -1;
    const after = i >= 0 ? rack[i].stripId : null;
    const next = i >= 0 ? rack[i + 1] : rack[0];
    strip.orderKey = this.resolveOrderKey(bayId, rackId, after, next ? next.stripId : null, strip.stripId);
  }

  /**
   * The key that puts a Strip at the END of a Rack, the way board/ops/create-strip.js's _applyCreateStrip
   * places a new one. keyBetween(null, null) is NOT this — it returns the
   * seed key, which lands mid-Rack once anything else is in there.
   */
  appendOrderKey(bayId, rackId, excludeStripId) {
    const rackStrips = this._state.rack(bayId, rackId).filter(s => s.stripId !== excludeStripId);
    const last = rackStrips.length ? rackStrips[rackStrips.length - 1].stripId : null;
    return this.resolveOrderKey(bayId, rackId, last, null, excludeStripId);
  }

  /** {isStaffed, consolidatedAt, receiverFor, …} bound from this._rules for `strip` — computeNla()'s staffing context (guide §4.5, e.g. DEPARTED's real Hand-Off-to-AP inhibit). `receiverFor(role)` is this Facility's receiving Position from the Strip's owner (docs/adr/0172 §3), and `ownerRole` lets a Strip whose owner already has the role stay with it (nla-common.js _handTo); a Facility with no LC Position is how a held ARRIVAL INBOUND is told to Coordinate (docs/adr/0014). Built once per call site rather than inline so every computeNla() call site stays in lockstep; each passes the Strip. */
  nlaCtx(strip, target = null) {
    const owner = (strip && strip.ownerPositionId) || null;
    return {
      isStaffed: this._rules.isStaffed, consolidatedAt: this._rules.consolidatedAt,
      receiverFor: (role) => (owner ? this._rules.receiverFor(owner, role) : null),
      handoffTargets: (stripType) => (owner ? this._rules.handoffTargets(owner, stripType) : []),
      ownerPositionId: owner, ownerRole: owner ? this._rules.roleOf(owner) : null,
      facilityId: this._rules.facilityId,
      releaseFor: this._rules.releaseFor, // docs/adr/0174: the takeoff gate's release
      // §9.7 rule 1 (docs/adr/0061) — the runway status view, on every
      // computeNla call site at once: the button, the advisory stamp, and the
      // drag. `targetRackId` is set only on the drag path (decisions.md Q27).
      runwayStatusFor: this._rules.runwayStatusFor,
      targetRackId: target ? target.rackId : undefined,
      // docs/adr/0074 — the recovery Case, the staffed lane the stack feeds, and
      // whether the flight is in the stack, for the carrier's NLA tables.
      carrierCase: this._rules.carrierCase,
      carrierLaneFor: this._rules.carrierLaneFor,
      carrierInStack: this._rules.carrierInStack,
      carrierCaseOf: this._rules.carrierCaseOf, // docs/adr/0156: the flight's own Case
    };
  }

  /** This Facility's runway status view, or null (no runways — nothing is runway-gated). */
  runwayStatusView() {
    return this._rules.runwayStatusFor();
  }

  /**
   * The rack a Strip lands in when something other than a drag places it in
   * `bay` (decisions.md Q26, S-R2-1): in a runway-queue Bay, the end its flight data
   * names or else the active end; anywhere else, the Bay's first rack as
   * always. Without it every NLA-queued departure sat in rwy-05 and was judged
   * against 05, whatever the active runway was.
   */
  placementRack(strip, bay) {
    // An SFA frequency Bay is placed by the flight's own frequency, so a Strip put
    // back by a system move (a Position signed on again, a hand-back from the Position it was consolidated at) returns to
    // the Rack that IS its frequency, not the first one (guide §4.2, D17).
    if (bay && bay.view === 'sfa-freqs') {
      const flightData = this._flightDataStore.getFlightData(strip.flightDataId);
      const rack = flightData && flightData.comms ? this._rules.sfaRackFor(bay.bayId, flightData.comms.workingFrequencyMhz) : null;
      if (rack) return rack;
    }
    return runwayRackFor(strip, this._flightDataStore.getFlightData(strip.flightDataId), this.runwayStatusView(), bay);
  }

  /**
   * After the flight's working frequency was rewritten (an airspace approval or its clearing, Block 22): a Strip on an
   * SFA frequency Rack, which IS its frequency (sfa.js), follows it, onto the Rack of the new frequency when the pool
   * has one, else to its owner's ordinary Bay for its state (Incirlik: `ap-sfa` -> `ap-inbound`). Never a state, owner
   * or Bay-to-another-Position change. Returns true when the Strip moved (the caller's op already bumps it).
   */
  followSfaFrequency(strip) {
    const bays = this._rules.baysFor(strip.ownerPositionId) || [];
    const bay = bays.find(b => b.bayId === strip.bayId);
    if (!bay || bay.view !== 'sfa-freqs') return false;
    const flightData = this._flightDataStore.getFlightData(strip.flightDataId);
    const mhz = flightData && flightData.comms ? flightData.comms.workingFrequencyMhz : null;
    const rackId = mhz == null ? null : this._rules.sfaRackFor(bay.bayId, mhz);
    if (rackId === strip.rackId) return false;
    let target = rackId ? { bay, rackId } : null;
    if (!target) {
      const other = bays.find(b => b.view !== 'sfa-freqs' && b.impliesState === strip.state);
      if (!other) return false;
      target = { bay: other, rackId: this.placementRack(strip, other) };
    }
    strip.bayId = target.bay.bayId;
    strip.rackId = target.rackId;
    strip.orderKey = this.resolveOrderKey(strip.bayId, strip.rackId, null, null, strip.stripId);
    return true;
  }

  /**
   * The receiving Position's Bay and Rack for a transfer-shaped step into `state` (an NLA or a final call): its SFA
   * frequency Bay when that Bay implies the state and the flight is on one of its frequencies, so a missed approach
   * goes back to AP on the Rack that IS the flight's frequency (LT-PAR-MISSED; the pilot never changed it, JO 7110.65BB
   * para 4-7-4 g, 5-10-15 c); otherwise the first Bay implying the state. Null when the Position has none.
   */
  transferTargetFor(positionId, state, strip) {
    const sfaBay = this._rules.baysFor(positionId).find(b => b.view === 'sfa-freqs' && b.impliesState === state);
    if (sfaBay && strip) {
      const flightData = this._flightDataStore.getFlightData(strip.flightDataId);
      const rackId = flightData && flightData.comms ? this._rules.sfaRackFor(sfaBay.bayId, flightData.comms.workingFrequencyMhz) : null;
      if (rackId) return { bay: sfaBay, rackId };
    }
    const bay = this._rules.bayForImpliedState(positionId, state);
    return bay ? { bay, rackId: this.placementRack(strip, bay) } : null;
  }

  /**
   * The owner's Bay that holds this Strip's type whatever its state (Bay
   * `holdsStripType`, docs/adr/0087), or null. A strip type with such a Bay keeps its state
   * on the Strip: no Bay implies it, so a drag never changes it, and a state
   * change never moves it — which also stops an OVERFLIGHT `INBOUND` being filed
   * under ARRIVAL's `INBOUND` Bay, the one thing the shared state names would
   * otherwise do.
   */
  stripTypeBayFor(strip, positionId = strip.ownerPositionId) {
    const bays = this._rules.baysFor(positionId);
    return bays.find(b => b.holdsStripType === strip.stripType) || null;
  }

  /**
   * A Bay configured with an implied EfspState (facility-config.js) is
   * treated as EXACTLY EQUIVALENT to pressing the NLA button for that
   * transition (guide §3.5 rule 4: "every NLA transition MUST also be
   * reachable by drag-and-drop... NLA is an accelerator, not the only
   * path" — accelerator for a specific transition, not an unrestricted
   * teleport to any state). Dropping into a Bay whose implied state isn't
   * the CURRENT state's one legal next step — or IS that step but it's
   * presently inhibited (no beacon code, incomplete flight plan, a hold in
   * force, ...) — is rejected exactly like invoking that NLA would be.
   * Without this, a drag (or a same-controller self-coordinated Transfer,
   * guide §4.8.3) could silently skip a Strip past every lifecycle check
   * NLA enforces — e.g. straight from PROPOSED into a CLEARED Bay with no
   * flight plan at all, which is exactly the bug this closes.
   * @returns {{ok:true, impliedState:string|null}|{ok:false, reason:string, detail:string}}
   */
  validateBayImpliedTransition(strip, targetBayId, targetRackId) {
    // docs/adr/0146: a VFR strip has no lifecycle, so a Bay's implied state or strip type never applies to it. Only a Bay
    // with a view of its own (an SFA frequency board, a final) is not somewhere it goes.
    if (sitsAnywhere(strip)) {
      const bay = this._rules.bayDescriptor(targetBayId);
      if (isComponentView(bay)) return { ok: false, reason: 'VALIDATION_ERROR', detail: `a ${strip.stripType} strip does not go in ${targetBayId}` };
      return { ok: true, impliedState: null };
    }
    // A strip-type Bay (`holdsStripType`, docs/adr/0087) takes only its own strip type's Strips.
    const holds = this._rules.bayHoldsStripType(targetBayId);
    if (holds && holds !== strip.stripType) {
      return { ok: false, reason: 'VALIDATION_ERROR', detail: `${targetBayId} holds ${holds} Strips only; a ${strip.stripType} Strip cannot be placed there` };
    }
    const stripTypeBay = this.stripTypeBayFor(strip);
    if (stripTypeBay) {
      // Another strip type's state-implying Bay is not somewhere this strip type goes.
      if (this._rules.bayImpliesState(targetBayId)) {
        return { ok: false, reason: 'VALIDATION_ERROR', detail: `a ${strip.stripType} Strip stays in ${stripTypeBay.bayId}; ${targetBayId} is another strip type's Bay` };
      }
      return { ok: true, impliedState: null };
    }
    const impliedState = this._rules.bayImpliesState(targetBayId);
    if (!impliedState || impliedState === strip.state) return { ok: true, impliedState }; // non-state-implying Bay, or already there — always fine

    // Per-State authority (guide §3.4's "normally owned by" column,
    // permission.js's canActOnState) — checked here too, not just in
    // board/ops/invoke-nla.js's _applyInvokeNla, because dragging into an implied-state Bay is the
    // OTHER path to the exact same transition (§3.5 rule 4: NLA is an
    // accelerator, never the only path). Gating only the NLA button would
    // leave this reachable by drag regardless of who "should" be advancing
    // the Strip. strip.ownerPositionId is the acting Position here —
    // `StripOps#dispatch` already verified actingPositionId === strip.ownerPositionId
    // before any op in board/ops/ runs.
    if (!this._rules.canActOnState(strip.ownerPositionId, strip.stripType, strip.state)) {
      return { ok: false, reason: 'PERMISSION_DENIED', detail: `${strip.state} is not ${strip.ownerPositionId}'s to advance` };
    }

    // ...and, for the same reason, a declined replica stays inert on this
    // path too (F-303): the drag IS the other way to make this transition, so
    // gating only the NLA button would leave it reachable by dropping the
    // replica into a state-implying Bay. Non-state-implying Bays returned
    // above, so tidying a dead replica off to one side is unaffected, and no
    // Bay implies DROPPED, so the Drop exception cannot arise here.
    const inert = this._rejectedReplicaRefusal(strip, impliedState);
    if (inert) return { ok: false, reason: inert.reason, detail: inert.detail };

    const flightData = this._flightDataStore.getFlightData(strip.flightDataId);
    const nla = this._rules.computeNla(strip, flightData, this._clock.now(), this.nlaCtx(strip, { bayId: targetBayId, rackId: targetRackId }));
    if (!nla || nla.inhibited) {
      return { ok: false, reason: (nla && nla.reason) || 'NLA_INHIBITED', detail: nla ? nla.inhibited : `no legal transition from ${strip.state}` };
    }
    // docs/adr/0074: the four carrier handoffs are four buttons and each
    // records its own trigger type (guide §9.12), so a drag into the Bay that
    // implies the NLA's own state is refused with the button's name rather than
    // moving the Strip without the stack effect and the tag.
    if (nla.carrierHandoff && nla.toState === impliedState) {
      const t = this._rules.carrierHandoffs[nla.carrierHandoff];
      return { ok: false, reason: 'VALIDATION_ERROR', detail: `use the ${t ? t.label : nla.carrierHandoff} button — a carrier handoff is recorded, not dragged` };
    }
    // docs/adr/0157: the same for a handoff offered beside the NLA (BOLTER into the pattern Bay).
    const sibling = alsoHandoffInto(nla, impliedState);
    if (sibling) {
      const t = this._rules.carrierHandoffs[sibling.carrierHandoff];
      return { ok: false, reason: 'VALIDATION_ERROR', detail: `use the ${t ? t.label : sibling.carrierHandoff} button — a carrier handoff is recorded, not dragged` };
    }
    // DES-ROLES §4.6: a departure the topology hands to another Facility goes there by its HANDOFF PROPOSE
    // (nla-handoff.js); a drag into a Bay implying HANDED_OFF would set the state with no PROPOSE.
    if (nla.handoffTo && nla.toState === impliedState) {
      return { ok: false, reason: 'VALIDATION_ERROR', detail: 'use the NLA or Coordinate — a handoff to another Facility is proposed, not dragged' };
    }
    if (nla.toState !== impliedState && (nla.alsoLegal || []).includes(impliedState)) {
      return { ok: true, impliedState };
    }
    if (nla.toState !== impliedState) {
      return {
        ok: false, reason: 'VALIDATION_ERROR',
        detail: `dropping here would set state to ${impliedState}, but the only valid next state from ${strip.state} is ${nla.toState}`,
      };
    }
    return { ok: true, impliedState };
  }

  /**
   * @returns {object|null} a rejection when this Facility has no such Bay, or (when `rackId` is passed, a client's
   * placement) the Bay has no such Rack: a Strip on a Rack no panel draws is as lost as one in no Bay. Else null.
   */
  requireKnownBay(bayId, strip, rackId) {
    if (!this._rules.bayExists(bayId)) return { ok: false, reason: 'VALIDATION_ERROR', detail: `no such Bay here: ${bayId}`, strip };
    if (arguments.length < 3) return null;
    // A Board whose rules know the Bay but describe none (a unit test's stub rules) has nothing to check against.
    const bay = this._rules.bayDescriptor(bayId);
    if (!bay || (bay.rackIds || []).includes(rackId)) return null;
    return { ok: false, reason: 'VALIDATION_ERROR', detail: `${rackId} is not a Rack of ${bayId}`, strip };
  }

  /**
   * A Bay with a `capacity` (facility-config.js's Bay descriptor flag; PAR's final
   * Bay holds one, §7.10) refuses one more Strip. Returns a refusal or null. A
   * DROPPED Strip does not count (it has left the Board), nor does `strip` itself,
   * so re-ordering inside the Bay is never refused.
   */
  bayFullRefusal(bayId, strip) {
    const bay = this._rules.bayDescriptor(bayId);
    if (!bay || !Number.isInteger(bay.capacity)) return null;
    const held = this._state.all().filter(s => s.bayId === bayId && s.state !== 'DROPPED' && s.stripId !== strip.stripId);
    if (held.length < bay.capacity) return null;
    return {
      reason: 'VALIDATION_ERROR',
      detail: `${bayId} holds ${bay.capacity} Strip${bay.capacity === 1 ? '' : 's'} at a time and ${held[0].callsign || held[0].stripId} is in it`,
    };
  }

  /**
   * A Strip is never placed on an SFA Rack that has no frequency (docs/adr/0171, DES-SSOT-P05-FREQ §5.2): the Rack IS
   * the flight's frequency (sfa.js), and with no SOT record for its service, or no answer at all, there is none to give.
   * A Strip already on that Rack may be re-ordered there: that places nothing. Returns a refusal or null.
   */
  sfaRackRefusal(bayId, rackId, strip) {
    if (strip && strip.bayId === bayId && strip.rackId === rackId) return null;
    if (!this._rules.sfaRackWithoutFrequency(bayId, rackId)) return null;
    return { reason: 'VALIDATION_ERROR', detail: `${rackId} has no frequency (the SOT holds none for it): file the Strip on a Rack with one` };
  }

  /**
   * The Bay a Strip in `state` sits in when `positionId` becomes its owner
   * without choosing one (docs/adr/0080, B3): the owner's Bay that implies the
   * state; else its first Bay that implies none (its coordination-style Bay);
   * else null, and the caller keeps the current Bay and says so. The rack is
   * the placement rule's (a runway queue's end), as for every other placement.
   * @returns {{bayId:string, rackId:string}|null}
   */
  bayForNewOwner(positionId, state, strip = null) {
    if (sitsAnywhere(strip)) {
      const bay = this.vfrBayFor(positionId);
      return bay ? { bayId: bay.bayId, rackId: this.placementRack(strip, bay) } : null;
    }
    // Never the filed-plan Bay (bay-kinds.js): it shows cards, so a Strip filed there is seen by nobody.
    const bays = this._rules.baysFor(positionId).filter(b => !isFiledPlans(b));
    const stripTypeBay = strip ? bays.find(b => b.holdsStripType === strip.stripType) : null;
    if (stripTypeBay) return { bayId: stripTypeBay.bayId, rackId: this.placementRack(strip, stripTypeBay) };
    // Never another strip type's Bay (`holdsStripType`, docs/adr/0087): a strip-type Bay implies no state, so the
    // "first Bay implying none" fallback used to pick ap-overflight for a DEPARTURE.
    const bay = bays.find(b => b.impliesState === state) || bays.find(b => !b.impliesState && !b.holdsStripType) || null;
    if (!bay) return null;
    return { bayId: bay.bayId, rackId: strip ? this.placementRack(strip, bay) : bay.rackIds[0] };
  }

  /**
   * Moves a Strip into its owner's Bay for a state it has just reached, when
   * that Position has one configured (guide §2, "Bay membership expresses
   * operational state"; §3.5 rule 4).
   *
   * A state-only transition used to change `state` and nothing else, so Mark
   * Cleared left the Strip in `cd-pending-clearance` reading CLEARED while
   * `cd-cleared` stayed empty, and the same at GC (`gc-taxi-out`) and LC
   * (`lc-airborne`) — the Bay name and the Strip contradicting each other
   * (docs/ui-findings/lane1.md F-102). The config already asserts the
   * equivalence in the other direction: dragging INTO one of these Bays
   * changes the state (validateBayImpliedTransition), so the Bay means the
   * state whichever way the Strip got there.
   *
   * Nothing happens when this owner has no Bay for the state — LUAW is the
   * live example, and LC's Strip correctly stays in `lc-runway-queue`.
   * `bayForImpliedState` FALLS BACK to the Position's first Bay when nothing
   * matches (facility-config.js), which is what a transfer wants and is
   * exactly wrong here: it would file a Strip reaching LUAW back under
   * `lc-runway-queue`'s own implied RUNWAY_QUEUE. Hence the explicit
   * `impliesState` re-check rather than trusting the lookup.
   */
  /**
   * docs/adr/0146: the Bay a VFR strip lands in at `positionId` when nobody chose one (a tag, an accepted handoff): the
   * Bay the facility file marks `vfr`, or null. A Position works VFR strips when it has one (data, never an id; the op
   * grant is the ceiling), and the client reads the same flag off the snapshot's Bays.
   */
  vfrBayFor(positionId) {
    return (this._rules.baysFor(positionId) || []).find(b => b.vfr === true) || null;
  }

  relocateForImpliedState(strip, toState) {
    if (sitsAnywhere(strip)) return; // no Bay implies a VFR state (docs/adr/0146)
    if (this.stripTypeBayFor(strip)) return; // its Bay holds it in every state (docs/adr/0087)
    const bay = this._rules.bayForImpliedState(strip.ownerPositionId, toState);
    if (!bay || bay.impliesState !== toState || bay.bayId === strip.bayId) return;
    strip.bayId = bay.bayId;
    strip.rackId = this.placementRack(strip, bay);
    strip.orderKey = this.appendOrderKey(bay.bayId, strip.rackId, strip.stripId);
  }
}

module.exports = { Placement };
