'use strict';
import { forceCaps } from '../../../../force-caps.js';
import { TOFI_ELIGIBLE_STATES } from '../../efsp-nla.js';
import { getActingPositions, sendEfspMutation } from '../../efsp-ws.js';
import { getEfspFlightData, getEfspStrip } from '../../efsp-state.js';
import { tofiAnswerersFor, tofiTargetsFor } from '../authority-mirror.js';
import { _isRejectedCoordinationReplica } from '../coordination-rules.js';
import { _resolveActingPositionId, _swallowRepeatAdvance } from '../dispatch.js';
import { openPopover, _sendFromPopover } from '../popover-portal.js';
import { allFacilityIds } from '../../facility-topology.js';
import { chooseFacility, choosePosition, targetPickerModel } from '../target-picker.js';
import { buildTargetPicker } from '../target-picker-view.js';


// D12 audit note: TAC_C2/AIC/GCI/JTAC must NEVER have coordination targets
// (authority-mirror.js coordinationTargetsFor) — that's what structurally prevents a
// HANDOFF/POINT_OUT/TRAFFIC/OPERATIONAL_REQUEST/AIT button from ever
// rendering for them, regardless of Position combination (see
// efsp-coordination-client.test.mjs's permanent regression guard). TOFI's
// OWN button (below) is the only coordination-shaped affordance any of
// those 4 Positions ever get, and it only ever dispatches kind:'TOFI' —
// structurally incapable of offering one of the 5 forbidden primitives.

/** ENTRY may be proposed from a fresh Strip, or retried after a REJECTED one — always from the ATC-side Strip, never the MISSION-side replica. */
export function _canProposeTofiEntry(strip) {
  if (tofiTargetsFor(strip).length === 0) return false;
  if (strip.stripType === 'MISSION') return false;
  if (_isRejectedCoordinationReplica(strip)) return false;
  // Not while a coordination is still open — a handoff replica CTR has not
  // accepted is a flight AP still works (board/tofi.js's `_applyTofiPropose`).
  if (strip.coordination && strip.coordination.state === 'INITIATED') return false;
  // The (role, state) gate the 5 primitives have had since docs/adr/0022 and
  // TOFI never did — a flight has to actually be airborne and enroute before
  // it can enter tactically controlled airspace. Client mirror of
  // crc-sync's TOFI_ELIGIBLE_STATES (coordination.js, authority/index.js), kept in lockstep by
  // efsp-coordination-client.test.mjs.
  if (TOFI_ELIGIBLE_STATES[strip.stripType] !== strip.state) return false;
  if (!strip.tofiCoordination) return true;
  return strip.tofiCoordination.state === 'REJECTED';
}

/** EXIT is only ever proposed from the ATC-side Strip, and only while tactical control is genuinely ACTIVE. */
export function _canProposeTofiExit(strip) {
  if (strip.stripType === 'MISSION') return false;
  if (_isRejectedCoordinationReplica(strip)) return false;
  return !!(strip.tofiCoordination && strip.tofiCoordination.state === 'ACTIVE');
}

/** Accept/Reject always render on the MISSION-side Strip — the receiving MRU controller's own record — for BOTH ENTRY and EXIT (mirrors crc-sync's own side-split in board/tofi.js exactly). */
export function _isPendingTofiReplica(strip) {
  return strip.stripType === 'MISSION' && !!strip.tofiCoordination && strip.tofiCoordination.state === 'INITIATED';
}

/** Transfer Comms is invocable on EITHER side of an accepted exchange that hasn't transferred comms yet. */
export function _canTransferTofiComms(strip) {
  return !!(strip.tofiCoordination && strip.tofiCoordination.acceptedAt && !strip.tofiCoordination.commsTransferred);
}

// The regimes offered when accepting tactical control (docs/adr/0053).
// Mirrors flight-data-store.js's SEPARATION_REGIMES; the server validates, this is
// the picker so nobody types one of five exact strings by hand. MARSA is
// first because it is the common military case — but it is a default nobody
// can accept without seeing, which is the point.
export const TOFI_ACCEPT_REGIMES = ['MARSA', 'ATC', 'USING_AGENCY', 'DUE_REGARD', 'SEE_AND_AVOID'];

// stripId -> the regime picked in that Strip's accept select, so a rebuild
// shows what the controller chose rather than the default. Cleared when the
// exchange is answered.
export const _tofiRegimeChoice = new Map();

/** ADR 0102: the MRU's own Strip of an ACTIVE ENTRY, with a separation regime still waiting for the airspace. Always allowed. */
export function _canMarkTofiEntered(strip) {
  const link = strip.tofiCoordination;
  if (strip.stripType !== 'MISSION' || !link || link.direction !== 'ENTRY' || link.state !== 'ACTIVE') return false;
  const flightData = getEfspFlightData(strip.flightDataId);
  return !!(flightData && flightData.tofi && flightData.tofi.pendingSeparationRegime);
}

/**
 * The Position a TOFI answer is sent as: the owner's TOFI answerer when this controller holds exactly one, else the usual
 * resolution (holding several is not a pick this makes).
 */
function _tofiActingPositionId(strip) {
  const answerers = strip.stripType === 'MISSION' ? tofiAnswerersFor(strip.ownerPositionId) : [];
  const held = answerers.filter(a => getActingPositions().includes(a));
  if (held.length === 1) return held[0];
  return _resolveActingPositionId(strip);
}

export function _dispatchTofi(strip, action, direction, overrides = {}) {
  strip = getEfspStrip(strip.stripId) || strip; // F-107 — see _dispatchCoordination
  const actingPositionId = action === 'PROPOSE' ? _resolveActingPositionId(strip) : _tofiActingPositionId(strip);
  if (!actingPositionId) return false;
  // Same class as the coordination responses above (F-101) — accepting or
  // rejecting a TOFI takes the answer buttons off the Strip and reflows the
  // Rack under the pointer. PROPOSE and TRANSFER_COMMS leave the Strip where
  // it is and take no control off it.
  if ((action === 'ACCEPT' || action === 'REJECT') && _swallowRepeatAdvance()) return false;
  if (action === 'ACCEPT' || action === 'REJECT') _tofiRegimeChoice.delete(strip.stripId);
  if (action === 'PROPOSE') {
    const op = { kind: 'TOFI', action: 'PROPOSE', direction, note: overrides.note || undefined };
    if (direction === 'ENTRY') {
      const target = overrides.target;
      if (!target) return false;
      op.toFacilityId = target.facilityId;
      op.toPositionId = target.positionId;
    }
    sendEfspMutation(actingPositionId, strip, op, { onAck: overrides.onAck });
  } else {
    const op = { kind: 'TOFI', action };
    // docs/adr/0053 — accepting an ENTRY means saying under which regime the
    // MRU is taking the aircraft. The server refuses an accept without one,
    // deliberately: §4.6.3 rule 1 and defect D14 put the regime in the
    // governing agreement, so it is asked for rather than derived.
    if (overrides.separationRegime) op.separationRegime = overrides.separationRegime;
    sendEfspMutation(actingPositionId, strip, op, { onAck: overrides.onAck });
  }
  return true;
}

/** "TOFI to TAC_C2" (live test T20's rule, S-ARCH-49): the control that sends a TOFI ENTRY names its target ("TOFI to …" before a pick). */
export function tofiSendLabel(toPositionId) { return `TOFI to ${toPositionId || '…'}`; }

let _openPopoverHandle = null;

function _closeTofiPopover() { if (_openPopoverHandle) _openPopoverHandle.close(); }

/**
 * TOFI ENTRY's popover — structurally simpler than _openCoordinatePopover:
 * no primitive choice (TOFI is the only thing this button ever sends), a
 * target picker ONLY when more than one counterpart exists (CTR's case —
 * TAC_C2/GCI's single-candidate case skips this popover entirely, see the
 * click handler below). Reuses the same degraded-track warning/required-
 * note pattern as the Coordinate popover (guide §4.6 rule 5 applies to
 * TOFI too — crc-sync's board/tofi.js enforces this identically for both).
 */
export function _openTofiEntryPopover(strip, anchorEl, counterparts) {
  _closeTofiPopover();
  const flightData = getEfspFlightData(strip.flightDataId);
  const degraded = !!(flightData && flightData.identity && flightData.identity.trackDegradationFlag && flightData.identity.trackDegradationFlag !== 'NONE');

  const popover = document.createElement('div');
  popover.className = 'efsp-coordinate-popover efsp-tofi-popover';

  if (degraded) {
    const warn = document.createElement('div');
    warn.className = 'efsp-coordinate-degraded-warning';
    warn.textContent = `Track degraded (${flightData.identity.trackDegradationFlag}) — verbal coordination required, note mandatory`;
    popover.appendChild(warn);
  }

  // DES-ROLES §4.2a: several counterparts are a choice (bay/target-picker.js): nothing preselected, Send disabled until
  // the receiver is known.
  let chosen = {};
  const model = () => targetPickerModel(counterparts, chosen, allFacilityIds());
  const picker = buildTargetPicker(popover, {
    onFacility: (f) => { chosen = chooseFacility(chosen, f); refresh(); },
    onPosition: (p) => { chosen = choosePosition(chosen, p); refresh(); },
    positionLabel: (c) => `${c.positionId} (${c.facilityId})`, positionTestId: 'tofi-counterpart',
  });

  const note = forceCaps(document.createElement('textarea'));
  note.className = 'efsp-coordinate-note';
  note.placeholder = degraded ? 'Verbal coordination note (required)' : 'Note (optional)';
  popover.appendChild(note);

  const sendBtn = document.createElement('button');
  sendBtn.className = 'efsp-coordinate-send-btn';
  function refresh() {
    const m = model();
    picker.showModel(m);
    sendBtn.disabled = !m.sendEnabled;
    sendBtn.textContent = tofiSendLabel(m.selected && m.selected.positionId);
  }
  refresh();
  sendBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const target = model().selected;
    if (!target) return;
    if (degraded && !note.value.trim()) {
      note.classList.add('efsp-coordinate-note-required');
      return;
    }
    _sendFromPopover(popover, sendBtn, (onAck) => _dispatchTofi(strip, 'PROPOSE', 'ENTRY', { target, note: note.value.trim(), onAck }));
  });
  popover.appendChild(sendBtn);

  _openPopoverHandle = openPopover({ el: popover, anchor: anchorEl, strip, onClose: () => { _openPopoverHandle = null; } });
}

/** Which Position proposed a TOFI. The MISSION-side Strip is always the receiving MRU's record, for both directions — _isPendingTofiReplica's own split. */
export function _tofiProposerOf(strip, tofi) {
  return strip.stripType === 'MISSION' ? tofi.peerPositionId : strip.ownerPositionId;
}

/**
 * What is stopping a proposed TOFI EXIT from being accepted, worded for the
 * side that is reading it (lane 3's F-307).
 *
 * Guide §4.6.3 rule 3 — the server refuses ACCEPT until separation_regime is
 * back to ATC. Only the ATC-side controller can do that (SREG exists on their
 * Strip alone), and until now only the MRU side was told, in the `title` of a
 * disabled button they could do nothing about.
 */
export function _tofiExitPrecondition(strip, tofi) {
  if (!tofi || tofi.direction !== 'EXIT' || tofi.state !== 'INITIATED') return null;
  const flightData = getEfspFlightData(strip.flightDataId);
  const regime = (flightData && flightData.tofi && flightData.tofi.separationRegime) || null;
  if (regime === 'ATC') return null;
  const shown = regime || 'unset';
  return strip.stripType === 'MISSION'
    ? `SEP REG is ${shown} — ${tofi.peerPositionId} must set it back to ATC before this exit can be accepted`
    : `SEP REG is ${shown} — set it back to ATC before ${tofi.peerPositionId} can accept this exit`;
}
