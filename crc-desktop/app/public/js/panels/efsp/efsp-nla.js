'use strict';

import { ROLES } from './roles.js';
import { roleOf } from './facility-topology.js';
import { handoffPressLabel, transferPressLabel } from './bay/nla-press.js';

// Client-side NLA button labels + the 400ms double-tap guard and 30s Undo-
// availability window (guide §3.5 rules 3 and 5). crc-sync's own
// guards are authoritative (see board/ops/invoke-nla.js's `_applyInvokeNla` and
// board/ops/undo.js's `_applyUndo`)
// — this exists so the button visibly disables/re-enables without waiting
// on a round trip, per §7.9's "local input -> visual feedback < 50ms, never
// waiting on the server" budget. Clock is injectable so the timing logic
// is testable without real setTimeout delays.

// [SOURCE-DEFINED] — mirrors crc-sync's STATES_BY_STRIP_TYPE (authority/index.js) and
// the strip-type `computeNla` functions (authority/strip-types/*.js) exactly,
// role-keyed since Phase 2 adds ARRIVAL. DEPARTED's press is the in-Facility TransferStrip (docs/adr/0007), labelled with the
// Position it resolves to (TRANSFER_PRESS_VERBS); a field with no AP labels its cross-Facility press from
// `strip.nla.handoffTo` (nlaButtonLabel). The table's entry is the label with no receiver named.
export const NLA_LABELS = {
  DEPARTURE: {
    PROPOSED:          'Send to Clearance',
    PENDING_CLEARANCE: 'Mark Cleared',
    // Not every aircraft pushes back: the action hands the cleared Strip to GC for pushback or taxi (human 2026-12-02).
    CLEARED:           'PBCK / TO GC',
    READY:             'Taxi',
    TAXI:              'To Runway Queue',
    RUNWAY_QUEUE:      'Line Up and Wait',
    LUAW:              'Cleared for Takeoff',
    DEPARTED:          'Hand Off…',
    HANDED_OFF:        'Drop',
  },
  // [SOURCE-DEFINED] ARRIVAL lifecycle labels (docs/adr/0008).
  ARRIVAL: {
    INBOUND:         'Hand to Tower',
    HANDED_TO_TOWER: 'On Final',
    TRAFFIC_PATTERN: 'On Final', // crc-sync docs/adr/0126: LC's pattern
    FINAL:           'Landed',
    LANDED:          'Taxi In',
    TAXI_IN:         'Drop',
  },
  // [SOURCE-DEFINED] OVERFLIGHT labels (docs/adr/0087; the states are the
  // guide's, the labels ours) — mirrors authority/strip-types/overflight.js's computeOverflightNla exactly.
  // IN_SECTOR's step is "leaves our airspace" (no transfer); handing the flight
  // to our next Facility is Coordinate/HANDOFF, so the label says what it does
  // and does not read as that (questions-round3 Q3-11).
  OVERFLIGHT: {
    INBOUND:    'Radar Contact',
    IN_SECTOR:  'Leaves Sector',
    HANDED_OFF: 'Drop',
  },
  // [SOURCE-DEFINED] — the guide's own mission lifecycle (the lifecycle list
  // under §3.4's [SOURCE-DEFINED] heading). WP4A second slice, mirroring
  // authority/strip-types/mission.js's computeMissionNla exactly.
  MISSION: {
    TASKED:      'Airborne',
    AIRBORNE:    'On Station',
    ON_STATION:  'Off Station',
    OFF_STATION: 'RTB',
    RTB:         'Drop',
  },
  // The carrier's strip types (crc-sync docs/adr/0156, 0157): one plain button per state, the button being the status, with
  // the server's `strip.nla.also` beside it (nla-also.js). A handoff is labelled by its own row (CARRIER_HANDOFFS, named by
  // the server's `strip.nla.carrierHandoff`); a drop reads DROP.
  CV_LAUNCH: {
    ON_DECK:     'LAUNCHED',
    CV_AIRBORNE: 'KILO',
    KILO:        'DROP',
  },
  CV_RECOVERY: {
    STACK:          'COMMENCE',
    COMMENCED:      'TO APPR',
    FINAL_APPROACH: 'DIRTY UP',
    DIRTY:          'FLY BULLS',
    BULLSEYE:       'TRAPPED',
    CV_PATTERN:     'TRAPPED',
    SIGNAL_CHARLIE: 'TRAPPED',
  },
  // ON_FINAL: PAR's NLA is Landed, the Strip going to GC (crc-sync docs/adr/0117). BOLTER_WAVEOFF: a missed approach goes
  // back to AP (decisions H137 LT-PQ1 a), a transfer labelled with the Position it resolves to (TRANSFER_PRESS_VERBS).
  FINAL: {
    ON_FINAL:       'Landed',
    BOLTER_WAVEOFF: 'Back…',
  },
  // crc-sync docs/adr/0146: a VFR strip has no next lifecycle step (its computeNla is null, so no NLA button): it is left
  // by "Radar service terminated", the menu's action. The label names that verb for completeness.
  VFR: {
    TRACKED: 'Radar service terminated',
  },
};

// The carrier's handoffs: a client mirror of crc-sync's carrier/handoffs.js (docs/adr/0156), drift-tested like the tables
// below. `from`, `cases` and `caseOf` as there; the menu (strip-menu.js) and the Marshal panel read them.
const CARRIER_STATE_LABELS = { CV_LAUNCH: true, CV_RECOVERY: true };

export const CARRIER_HANDOFFS = {
  LAUNCH_TO_DEPARTURE:  { label: 'LAUNCHED',             trigger: 'CONTROLLER_INITIATED', from: [ROLES.CV_PRIFLY], cases: ['II', 'III'], caseOf: 'SHIP' },
  LAUNCH_TO_MARSHAL:    { label: 'TO MARSHAL',           trigger: 'CONTROLLER_INITIATED', from: [ROLES.CV_PRIFLY], cases: ['I'], caseOf: 'SHIP' },
  DEPARTURE_TO_MARSHAL: { label: 'TO MARSHAL',           trigger: 'CONTROLLER_INITIATED', from: [ROLES.CV_DEP], cases: ['I', 'II', 'III'], caseOf: 'SHIP' },
  COMMENCE:             { label: 'COMMENCE',             trigger: 'CONTROLLER_INITIATED', from: [ROLES.CV_MARSHAL], cases: ['II', 'III'], caseOf: 'FLIGHT' },
  TO_APPROACH:          { label: 'TO APPR',              trigger: 'CONTROLLER_INITIATED', from: [ROLES.CV_MARSHAL], cases: ['II', 'III'], caseOf: 'FLIGHT' },
  CASE_I_TO_PRIFLY:     { label: 'SGNL C',               trigger: 'CONTROLLER_INITIATED', from: [ROLES.CV_MARSHAL], cases: ['I'], caseOf: 'FLIGHT' },
  RETURN_TO_STACK:      { label: 'BACK TO STACK',        trigger: 'CONTROLLER_INITIATED', from: [ROLES.CV_MARSHAL, ROLES.CV_APP], cases: ['II', 'III'], caseOf: 'FLIGHT' },
  ABORT_TO_STACK:       { label: 'ABORT TO CASE II/III', trigger: 'CONTROLLER_INITIATED', from: [ROLES.CV_MARSHAL], cases: ['II', 'III'], caseOf: 'SHIP' },
  // crc-sync docs/adr/0157: the end of an approach.
  TRAPPED:              { label: 'TRAPPED',              trigger: 'CONTROLLER_INITIATED', from: [ROLES.CV_APP], cases: ['II', 'III'], caseOf: 'FLIGHT' },
  BOLTER:               { label: 'BOLTER',               trigger: 'CONTROLLER_INITIATED', from: [ROLES.CV_APP], cases: ['II', 'III'], caseOf: 'FLIGHT' },
  CASE_I_TRAPPED:       { label: 'TRAPPED',              trigger: 'CONTROLLER_INITIATED', from: [ROLES.CV_PRIFLY], cases: ['I'], caseOf: 'FLIGHT' },
  CASE_I_BOLTER:        { label: 'BOLTER',               trigger: 'CONTROLLER_INITIATED', from: [ROLES.CV_PRIFLY], cases: ['I'], caseOf: 'FLIGHT' },
};

// crc-sync docs/adr/0126: an ARRIVAL NLA that LC's pattern cells (9J-ENTRY, 9J-OPTION) turned towards the pattern, keyed
// `from>to` on the server's own `strip.nla.toState`: PAT sends the arrival into the pattern, a touch-and-go or low approach
// puts it back into closed traffic (JO 7110.65 ¶3-10-11 "closed traffic").
export const ARRIVAL_PATTERN_NLA_LABELS = { 'HANDED_TO_TOWER>TRAFFIC_PATTERN': 'In pattern', 'FINAL>TRAFFIC_PATTERN': 'Closed traffic' };

// The NLA presses labelled with the Position they hand the Strip to (DES-ROLES §4.7, slice 6), by strip type and state:
// `<verb> to <id>` from the server's `strip.nla` (bay/nla-press.js transferPressLabel), `<verb>…` when it names none or
// several. DEPARTED hands the departure to AP's role; FINAL's missed approach goes back to it (crc-sync final.js).
// ON_FINAL's transfer (Landed, to GC) keeps the state table's own label.
export const TRANSFER_PRESS_VERBS = { DEPARTURE: { DEPARTED: 'Hand Off' }, FINAL: { BOLTER_WAVEOFF: 'Back' } };

/** The label on a Strip's NLA button: the handoff's own name when the server says the NLA is one, else the strip type's state table. */
export function nlaButtonLabel(strip) {
  const across = handoffPressLabel(strip && strip.nla); // a field with no AP: the press names its target (DES-ROLES §4.6)
  if (across) return across;
  const t = strip && strip.nla && strip.nla.carrierHandoff;
  if (t && CARRIER_HANDOFFS[t]) return CARRIER_HANDOFFS[t].label;
  // A carrier Strip whose next step is the drop (a Case I launch on deck, a launch at KILO) reads DROP (docs/adr/0156).
  if (strip && CARRIER_STATE_LABELS[strip.stripType] && strip.nla && strip.nla.toState === 'DROPPED') return 'DROP';
  const verb = strip && (TRANSFER_PRESS_VERBS[strip.stripType] || {})[strip.state];
  if (verb) return transferPressLabel(strip.nla, verb);
  if (strip && strip.stripType === 'ARRIVAL' && strip.nla && strip.nla.toState) {
    const pattern = ARRIVAL_PATTERN_NLA_LABELS[`${strip.state}>${strip.nla.toState}`];
    if (pattern) return pattern;
  }
  return strip ? nlaLabelFor(strip.state, strip.stripType) : null;
}

export function nlaLabelFor(state, stripType = 'DEPARTURE') {
  return (NLA_LABELS[stripType] || {})[state] || null;
}

// [SOURCE-DEFINED] (guide §3.4) — mirrors authority/strip-types/departure.js's marker.
// Per-State authority (guide §3.4's "normally owned by" column), client
// mirror of crc-sync's STATE_OWNERS_BY_STRIP_TYPE (authority/index.js) and
// permission.js's canActOnState. The SERVER check (board/ops/invoke-nla.js's
// `_applyInvokeNla` and board/placement.js's
// `validateBayImpliedTransition`,
// docs/adr/0010) is what's actually authoritative and load-bearing.
//
// This copy used to be what greyed the NLA button out before a click. It is
// not any more: crc-sync now stamps every Strip it broadcasts with `nla` —
// what pressing that button would do right now, and the reason it would be
// refused when it would be — so the panel renders the server's own answer
// with its own wording (bay-view.js's NLA block, docs/ui-findings/lane4.md
// F-408). Keeping a local copy of three of the server's dozen-odd inhibit
// rules would be two sources for one question, and the smaller source is the
// one that drifts.
//
// So this is now drift-tested only, exactly like COORDINATION_OP_KINDS and
// TOFI_OP_KINDS below — the tables are still worth holding to the authority tables,
// and the function is still what makes them testable.
export const DEPARTURE_STATE_OWNERS = {
  PROPOSED:          [ROLES.OPS],
  PENDING_CLEARANCE: [ROLES.CD],
  CLEARED:           [ROLES.CD],
  READY:             [ROLES.GC],
  TAXI:              [ROLES.GC],
  RUNWAY_QUEUE:      [ROLES.LC],
  LUAW:              [ROLES.LC],
  DEPARTED:          [ROLES.LC],
  HANDED_OFF:        [ROLES.AP, ROLES.CTR, ROLES.LC], // docs/adr/0022 bug fix; LC drops its copy (DES-ROLES §4.6) — mirrors the authority tables exactly
};

// [SOURCE-DEFINED] ARRIVAL lifecycle authority (docs/adr/0008/0010). CTR
// added to INBOUND (WP4A, docs/adr/0014) — mirrors the authority tables exactly.
export const ARRIVAL_STATE_OWNERS = {
  INBOUND:         [ROLES.AP, ROLES.CTR],
  HANDED_TO_TOWER: [ROLES.LC],
  TRAFFIC_PATTERN: [ROLES.LC], // crc-sync docs/adr/0126
  FINAL:           [ROLES.LC],
  LANDED:          [ROLES.LC],
  TAXI_IN:         [ROLES.GC],
};

// [SOURCE-DEFINED] OVERFLIGHT lifecycle authority (docs/adr/0087) — mirrors the authority tables exactly.
export const OVERFLIGHT_STATE_OWNERS = {
  INBOUND:    [ROLES.AP, ROLES.CTR],
  IN_SECTOR:  [ROLES.AP, ROLES.CTR],
  HANDED_OFF: [ROLES.AP, ROLES.CTR],
};

// [SOURCE-DEFINED] — the guide's own mission lifecycle (the lifecycle list
// under §3.4's [SOURCE-DEFINED] heading). WP4A second slice, mirroring crc-sync's MISSION_STATE_OWNERS (authority/strip-types/mission.js) exactly.
// AIC/JTAC deliberately absent — see that module's own comment.
export const MISSION_STATE_OWNERS = {
  TASKED:      [ROLES.TAC_C2, ROLES.GCI],
  AIRBORNE:    [ROLES.TAC_C2, ROLES.GCI],
  ON_STATION:  [ROLES.TAC_C2, ROLES.GCI],
  OFF_STATION: [ROLES.TAC_C2, ROLES.GCI],
  RTB:         [ROLES.TAC_C2, ROLES.GCI],
};

// WP4A (docs/adr/0015) — client mirror of coordination.js's primitive
// table, same "UX convenience, not a second source of enforcement" caveat
// as everything else in this file. Used only for display (Coordinate
// popover labels, POINT_OUT badge text) — bay-view.js's own
// coordination targets/dispatch never consult this for anything gating.
export const COORDINATION_OP_KINDS = ['HANDOFF', 'POINT_OUT', 'TRAFFIC', 'OPERATIONAL_REQUEST', 'AIT'];

// WP4A second slice — client mirror of crc-sync's TOFI_OP_KINDS (authority/op-kinds.js), same
// convenience-only caveat. Used only by the drift test below — bay-view.js
// gates its own TOFI button off tofiTargetsFor (which Positions have a
// valid target, not which op kinds exist), consistent with how
// COORDINATION_OP_KINDS above is also drift-tested only, never consulted
// by bay-view.js's own gating logic.
export const TOFI_OP_KINDS = ['TOFI'];

// WP4A gap-closure (docs/adr/0022) — client mirror of coordination.js's
// COORDINATION_ELIGIBLE_STATES, same "UX convenience, server has the real
// gate in _applyCoordinationPropose" caveat as everything else here.
// bay-view.js's _canProposeCoordination consults this directly (unlike
// COORDINATION_OP_KINDS above, which only the drift test reads).
export const COORDINATION_ELIGIBLE_STATES = { ARRIVAL: 'INBOUND', DEPARTURE: 'HANDED_OFF', OVERFLIGHT: 'IN_SECTOR' };

// DES-ROLES §4.2a: which topology direction a HANDOFF of each strip type follows, a mirror of crc-sync's strip-type
// families' `handoffDirection` (DEPARTURE its own departureHandoff, ARRIVAL every arrivalFrom naming the owner, BOTH
// the union). A strip type not listed (the server's `null`) is not handed off. Read by authority-mirror.js.
export const HANDOFF_DIRECTION = { DEPARTURE: 'DEPARTURE', ARRIVAL: 'ARRIVAL', OVERFLIGHT: 'BOTH' };

// TOFI's own eligibility gate — client mirror of coordination.js's
// TOFI_ELIGIBLE_STATES (OVERFLIGHT at IN_SECTOR, docs/adr/0087). Read by
// bay-view.js's _canProposeTofiEntry.
export const TOFI_ELIGIBLE_STATES = { DEPARTURE: 'HANDED_OFF', ARRIVAL: 'INBOUND', OVERFLIGHT: 'IN_SECTOR' };

// The carrier's three strip types — mirrors the authority tables exactly (crc-sync docs/adr/0074).
export const LAUNCH_STATE_OWNERS = { ON_DECK: [ROLES.CV_PRIFLY], CV_AIRBORNE: [ROLES.CV_DEP], KILO: [ROLES.CV_DEP] };
export const RECOVERY_STATE_OWNERS = {
  STACK: [ROLES.CV_MARSHAL], COMMENCED: [ROLES.CV_MARSHAL], FINAL_APPROACH: [ROLES.CV_APP], DIRTY: [ROLES.CV_APP],
  BULLSEYE: [ROLES.CV_APP], CV_PATTERN: [ROLES.CV_APP], SIGNAL_CHARLIE: [ROLES.CV_PRIFLY],
};
// FINAL is PAR's only (crc-sync docs/adr/0156 took the carrier off it).
export const FINAL_STATE_OWNERS = { ON_FINAL: [ROLES.PAR], BOLTER_WAVEOFF: [ROLES.PAR] };

// crc-sync docs/adr/0146: a VFR strip has no state owners; its holder works it (authority family `ownerWorksEveryState`).
export const VFR_STATE_OWNERS = {};
/** The strip types whose holder works every live state (crc-sync authority/strip-types/vfr.js `ownerWorksEveryState`). */
export const HOLDER_WORKS_EVERY_STATE = Object.freeze({ VFR: ['TRACKED'] });

export const STATE_OWNERS_BY_STRIP_TYPE = {
  DEPARTURE: DEPARTURE_STATE_OWNERS, ARRIVAL: ARRIVAL_STATE_OWNERS, OVERFLIGHT: OVERFLIGHT_STATE_OWNERS, MISSION: MISSION_STATE_OWNERS,
  CV_LAUNCH: LAUNCH_STATE_OWNERS, CV_RECOVERY: RECOVERY_STATE_OWNERS, FINAL: FINAL_STATE_OWNERS, VFR: VFR_STATE_OWNERS,
};

/**
 * The owners name roles (DES-ROLES §4.2): the acting Position's role is looked up in the snapshot's topology, and a
 * Position the topology does not name has no role and owns nothing.
 * @param {string} actingPositionId
 * @param {string} stripType
 * @param {string} state — the Strip's CURRENT state (the one being advanced FROM)
 * @returns {boolean}
 */
export function canActOnState(actingPositionId, stripType, state) {
  if (HOLDER_WORKS_EVERY_STATE[stripType]) return HOLDER_WORKS_EVERY_STATE[stripType].includes(state);
  const owners = (STATE_OWNERS_BY_STRIP_TYPE[stripType] || {})[state];
  const role = roleOf(actingPositionId);
  return !!owners && role !== null && owners.includes(role);
}

export const DOUBLE_TAP_MS = 400;

/**
 * @param {number|null} lastInvokedAt timestamp of the last advancing press, or null
 *
 * bay-view.js's _swallowRepeatAdvance is the caller, and it keys this
 * BOARD-WIDE rather than per Strip — deliberately unlike crc-sync's own
 * 400ms guard (board-store.js's double-tap map). The bug this catches (lane 1's F-101) is the second tap landing
 * on the neighbour that reflowed up under the pointer once the first Strip was
 * transferred away, which no per-stripId key can see.
 */
export function isWithinDoubleTapWindow(lastInvokedAt, now) {
  return lastInvokedAt != null && (now - lastInvokedAt) < DOUBLE_TAP_MS;
}

// Board staleness (guide §5.6 rule 5) — "a controller MUST never be unable
// to tell that the Board they are reading is frozen." Pure threshold check,
// same clock-injectable discipline as the two functions above, driven by
// ws-hub.js's per-tick efsp-heartbeat (not by "time since any EFSP message",
// which would false-positive on a genuinely quiet Board).
export const DEFAULT_STALE_THRESHOLD_SECONDS = 10;

/** @param {number|null} lastHeartbeatAt timestamp of the last received efsp-heartbeat, or null if none has arrived yet this session */
export function isEfspBoardStale(lastHeartbeatAt, now, thresholdSeconds = DEFAULT_STALE_THRESHOLD_SECONDS) {
  if (lastHeartbeatAt == null) return false; // nothing to compare yet — not stale, just not-yet-connected
  return (now - lastHeartbeatAt) >= thresholdSeconds * 1000;
}

// UI-A U8: once the mission line a TOFI exchange is with has gone OFF_STATION or RTB, the
// flight is leaving tactical control, so the ATC side's next step is the TOFI Exit. The Strip
// shows it in the NLA slot (strip-view.js's _buildLifeBlock). Pure: the caller looks the mission
// Strip up (the ATC Strip's tofiCoordination.peerStripId).
export const TOFI_EXIT_DUE_MISSION_STATES = ['OFF_STATION', 'RTB'];

/** True when `strip` (an ATC-side Strip in ACTIVE TOFI) should offer TOFI Exit as its primary action. */
export function tofiExitDueFor(strip, missionStrip) {
  if (!strip || strip.stripType === 'MISSION') return false;
  const tofi = strip.tofiCoordination;
  if (!tofi || tofi.state !== 'ACTIVE') return false;
  return !!missionStrip && missionStrip.stripType === 'MISSION'
    && TOFI_EXIT_DUE_MISSION_STATES.includes(missionStrip.state);
}
