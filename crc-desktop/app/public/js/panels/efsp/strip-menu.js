'use strict';
import { getAllEfspAirspaces, getEfspCorrelationForStrip, getEfspFlightData, getAllEfspStrips, getEfspStrip, otherLiveStripsForFlightData } from './efsp-state.js';
import { acknowledgeableTransits, cancelableTransits, completableTransits, requestTransitChoices } from './transit-rules.js';
import { requestTransit, sendTransitOp } from './transit-actions.js';
import { openTransitPopover } from './bay/popovers/transit.js';
import { toggleOffset } from './efsp-gestures.js';
import { getActingPositions, sendEfspMutation } from './efsp-ws.js';
import { noteEfspGesture } from './efsp-metrics-client.js';
import { correlationBadgeFor, showOnMapTrackFor, showStripOnMap } from './correlation-highlight.js';
import { _dispatchCorrelation, _dispatchGesture, _dispatchHandBack, _handBackBayFor, _resolveActingPositionId } from './bay/dispatch.js';
import { approvesAirspaceEntry, handBackTargetsFor, hasCoordinationTargets, tofiTargetsFor } from './bay/authority-mirror.js';
import { openPopover } from './bay/popover-portal.js';
import { _canApproveAirspaceEntry, _canConvertToArrival, _openAirspaceEntryPopover, _openEntryBlockPopover, _pendingConvertStripId, _usingAgencyEntryChoices } from './bay/popovers/airspace-entry.js';
import { _openBindPopover } from './bay/popovers/bind.js';
import { _openDivertPopover } from './bay/popovers/divert.js';
import { openRemarksPopover, remarksEditable } from './bay/popovers/remarks.js';
import { divertOffer } from './divert-rules.js';
import { _canProposeCoordination, _dispatchCoordination, _openCoordinatePopover, coordinationMenuTitle } from './bay/popovers/coordination.js';
import { _isPendingCoordinationReplica, _isRejectedCoordinationReplica } from './bay/coordination-rules.js';
import { _openMarsaPopover } from './bay/popovers/marsa.js';
import { _canProposeTofiEntry, _canProposeTofiExit, _dispatchTofi, _openTofiEntryPopover, tofiSendLabel } from './bay/popovers/tofi.js';
import { _appendDropButton, _appendExpandButton } from './bay/strip-expanded.js';
import { _setPendingConvertStripId } from './bay/popovers/airspace-entry.js';
import { _openJoinPopover, _openSplitPopover } from './bay/popovers/formation.js';
import { _dispatchHandoffStep, _openControlReleasePopover } from './bay/popovers/control-release.js';
import { handoffSteps } from './control-release-rules.js';
import { holdsFormationGrant, joinOffer, splitOffer } from './formation-rules.js';
import { convertStripToArrival, ifrStripTypesAt } from './panel/create-strip.js';
import {
  assignCode, canAssignCode, canCancelFlightFollowing, canCancelIfr, cancelFlightFollowing, canRecallVfrHandoff, canTerminateRadarService, cancelIfr, changeToIfr, initiateVfrHandoff,
  recallVfrHandoff, terminateRadarService, vfrHandoffTargets,
} from './flight-following.js';
import { isVfrStrip } from './vfr.js';
import { _stripEl } from './strip-dom.js';
import { isParFinalStrip } from './bay-views.js';
import { parTerminalOp, parTerminalRecorded, parTerminals } from './par-model.js';
import { showParFlight } from './par-panel.js';
import { patternConversionBlockedBy, patternConversionsFor } from './pattern-rules.js';
import { carrierMenuItems } from './carrier-menu-rules.js';
import { carrierCaseValue, carrierFlightCase, carrierOfStrip } from './carrier-state.js';
import { carrierLanes } from './carrier-lanes.js';
import { openCarrierCallsignPopover } from './bay/popovers/carrier-callsign.js';

// The Strip's tools column and the ⋯ menu (DESK-SPLIT, split out of strip-view.js): everything a controller starts from a Strip.

/**
 * Everything the controller can START on this Strip, grouped. An item a
 * Position can never use is left out; one it can use but not right now is
 * listed, disabled, with the reason — so the menu teaches what exists.
 * @returns {{group:string, key:string, label:string, cls:string, enabled:boolean, reason?:string, run:(anchor:HTMLElement, item:HTMLElement)=>boolean|void}[]}
 */
function _stripMenuItems(strip) {
  if (_isRejectedCoordinationReplica(strip)) return [];
  const items = [];
  const acting = _resolveActingPositionId(strip);
  const pendingIn = _isPendingCoordinationReplica(strip);
  const answerFirst = 'answer the pending proposal first';

  // Start
  // H2 / H40 (docs/adr/0080): an AIC- or JTAC-held line goes back to TAC_C2
  // from here, since a controller holding only that Position has no TAC_C2 tab
  // to drag it to. One item per target.
  for (const to of handBackTargetsFor(strip.ownerPositionId)) {
    const bay = _handBackBayFor(strip, to);
    const holdsOwner = acting === strip.ownerPositionId; // acting as another Position cannot transfer this line
    const ok = holdsOwner && !!bay && !pendingIn;
    items.push({ group: 'Start', key: `hand-back-${to}`, label: `Hand back to ${to}`, cls: 'efsp-hand-back-btn', enabled: ok,
      reason: !holdsOwner ? `you do not hold ${strip.ownerPositionId}` : !bay ? `${to} has no Bay for this line` : pendingIn ? answerFirst : '',
      title: `Transfer this line back to ${to}`,
      run: () => _dispatchHandBack(strip, to) });
  }
  // U7 (docs/adr/0080): the proposer can always leave its own exchange — a link
  // the other side can no longer answer must not strand the Strip.
  if (acting === strip.ownerPositionId && strip.coordination && !strip.coordination.mintedForCoordination
      && (strip.coordination.state === 'INITIATED' || strip.coordination.state === 'ACTIVE')) {
    const open = strip.coordination.state === 'INITIATED';
    items.push({ group: 'Start', key: 'coordination-cancel', label: open ? 'Cancel proposal' : 'End coordination', cls: 'efsp-coordinate-btn', enabled: true,
      title: open ? 'Withdraw the open proposal' : 'Close this exchange on your Strip (the other side keeps its own)',
      run: () => _dispatchCoordination(strip, strip.coordination.primitive, 'CANCEL') });
  }
  // docs/adr/0101: the steps of an accepted HANDOFF are also here, so a Strip whose row is scrolled out still has them.
  for (const step of handoffSteps(strip, acting)) {
    items.push({ group: 'Start', key: `handoff-${step.key.toLowerCase()}`, label: step.label, cls: 'efsp-coordinate-btn', enabled: step.enabled,
      reason: step.reason || '', title: step.title,
      run: (anchor) => (step.form ? _openControlReleasePopover(strip, anchor, step.form) : _dispatchHandoffStep(strip, step.key)) });
  }
  if (hasCoordinationTargets(strip)) {
    const ok = _canProposeCoordination(strip) && !!acting;
    let reason = '';
    if (!ok) {
      if (pendingIn) reason = answerFirst;
      else if (strip.coordination && strip.coordination.state === 'INITIATED') reason = 'a proposal is already open';
      else if (strip.coordination && strip.coordination.state === 'ACTIVE') reason = 'already coordinated';
      else reason = `not from ${String(strip.state).replace(/_/g, ' ')}`;
    }
    items.push({ group: 'Start', key: 'coordinate', label: 'Coordinate…', cls: 'efsp-coordinate-btn', enabled: ok, reason,
      title: coordinationMenuTitle(strip),
      run: (anchor) => _openCoordinatePopover(strip, anchor) });
  }
  if (tofiTargetsFor(strip).length > 0 && strip.stripType !== 'MISSION') {
    if (_canProposeTofiExit(strip)) {
      items.push({ group: 'Start', key: 'tofi-exit', label: 'TOFI Exit…', cls: 'efsp-coordinate-btn', enabled: true,
        title: `Propose returning separation to ${strip.tofiCoordination.peerPositionId}`,
        run: () => _dispatchTofi(strip, 'PROPOSE', 'EXIT') });
    } else {
      const ok = _canProposeTofiEntry(strip);
      const tofi = strip.tofiCoordination;
      const reason = ok ? '' : pendingIn ? answerFirst
        : tofi && tofi.state === 'INITIATED' ? 'a TOFI proposal is already open'
          : `not from ${String(strip.state).replace(/_/g, ' ')}`;
      const counterparts = tofiTargetsFor(strip);
      // One counterpart sends at once, so the item names it ("TOFI to CTR", T20's rule); a choice opens the picker.
      const only = counterparts.length === 1 ? counterparts[0] : null;
      items.push({ group: 'Start', key: 'tofi', label: only ? tofiSendLabel(only.positionId) : 'TOFI…', cls: 'efsp-coordinate-btn', enabled: ok, reason,
        title: only ? `Propose a Transfer of Flight Information to ${only.positionId}` : 'Propose a Transfer of Flight Information to a Military Radar Unit',
        run: (anchor) => {
          if (only) _dispatchTofi(strip, 'PROPOSE', 'ENTRY', { target: only });
          else _openTofiEntryPopover(strip, anchor, counterparts);
        } });
    }
  }
  // crc-sync docs/adr/0119: the using agency (Incirlik's OPS) approves or clears entry on a Strip it does not hold.
  const agency = _usingAgencyEntryChoices(strip);
  if (agency.length > 0) {
    const entryId = strip.airspaceEntry && strip.airspaceEntry.airspaceId;
    const mine = entryId ? agency.find(c => c.airspace.airspaceId === entryId) : null;
    if (mine) {
      // crc-sync docs/adr/0128 §3: the altitude block the flight works in (set, amend, lift).
      items.push({ group: 'Start', key: 'entry-block', label: 'Entry block…', cls: 'efsp-coordinate-btn', enabled: !pendingIn,
        reason: pendingIn ? answerFirst : '', title: `the altitude block in the airspace, as ${mine.positionId}`,
        run: (anchor) => _openEntryBlockPopover(strip, anchor, mine.positionId) });
      items.push({ group: 'Start', key: 'leave-airspace', label: 'Leave airspace', cls: 'efsp-coordinate-btn', enabled: !pendingIn,
        reason: pendingIn ? answerFirst : '', title: `as ${mine.positionId}, the using agency`,
        run: () => { sendEfspMutation(mine.positionId, strip, { kind: 'ClearAirspaceEntry' }); } });
    } else if (!entryId) {
      items.push({ group: 'Start', key: 'airspace', label: 'Airspace…', cls: 'efsp-coordinate-btn', enabled: !pendingIn,
        reason: pendingIn ? answerFirst : '', title: 'Approve this flight into an airspace you are the using agency for',
        run: (anchor) => _openAirspaceEntryPopover(strip, anchor, agency) });
    }
  } else if (approvesAirspaceEntry(strip.ownerPositionId)) {
    const ok = _canApproveAirspaceEntry(strip) && !pendingIn;
    if (strip.airspaceEntry) {
      items.push({ group: 'Start', key: 'entry-block', label: 'Entry block…', cls: 'efsp-coordinate-btn', enabled: ok && !!acting,
        reason: ok ? '' : answerFirst, title: 'the altitude block this flight works in the airspace',
        run: (anchor) => { if (acting) _openEntryBlockPopover(strip, anchor, acting); } });
      items.push({ group: 'Start', key: 'leave-airspace', label: 'Leave airspace', cls: 'efsp-coordinate-btn', enabled: ok,
        reason: ok ? '' : answerFirst,
        run: () => { if (acting) sendEfspMutation(acting, strip, { kind: 'ClearAirspaceEntry' }); } });
    } else {
      items.push({ group: 'Start', key: 'airspace', label: 'Airspace…', cls: 'efsp-coordinate-btn', enabled: ok,
        reason: ok ? '' : answerFirst, title: 'Approve this flight into an airspace, on its frequency',
        run: (anchor) => _openAirspaceEntryPopover(strip, anchor) });
    }
  }

  // crc-sync docs/adr/0128 (H151): ask the side that separates an active MOA's, warning or restricted area's users for a
  // transit (approved at once when this controller also decides it); withdraw a request not yet answered.
  const heldHere = getActingPositions(strip.facilityId || undefined);
  const transitChoices = requestTransitChoices(strip, getEfspFlightData(strip.flightDataId), getAllEfspAirspaces(), heldHere);
  const nameOf = (a) => (a.definition && a.definition.name) || a.airspaceId;
  if (transitChoices.length === 1) {
    const only = transitChoices[0];
    items.push({ group: 'Start', key: 'transit-request', label: only.deciderPositionId ? `Transit ${nameOf(only.airspace)} (approve)` : `Request transit ${nameOf(only.airspace)}`,
      cls: 'efsp-coordinate-btn', enabled: true,
      title: only.deciderPositionId ? `as ${only.positionId}, approved as ${only.deciderPositionId}` : `Ask for a transit of ${nameOf(only.airspace)}, as ${only.positionId}`,
      run: () => { requestTransit(only, strip.flightDataId); } });
  } else if (transitChoices.length > 1) {
    items.push({ group: 'Start', key: 'transit-request', label: 'Transit…', cls: 'efsp-coordinate-btn', enabled: true,
      title: 'Ask for a transit of an active MOA, warning or restricted area', run: (anchor) => openTransitPopover(strip, anchor, transitChoices) });
  }
  for (const c of cancelableTransits(strip, getAllEfspAirspaces(), heldHere)) {
    items.push({ group: 'Start', key: `transit-cancel-${c.airspace.airspaceId}`, label: `Cancel transit request ${nameOf(c.airspace)}`, cls: 'efsp-coordinate-btn',
      enabled: true, title: `as ${c.positionId}`, run: () => { sendTransitOp(c.positionId, c.airspace, 'CancelTransit', strip.flightDataId); } });
  }
  // crc-sync ADR 0144 (H171 SUA-Q1 b): the flight has passed; a re-entry is unapproved again.
  for (const c of completableTransits(strip, getAllEfspAirspaces(), heldHere)) {
    items.push({ group: 'Start', key: `transit-complete-${c.airspace.airspaceId}`, label: `Transit complete ${nameOf(c.airspace)}`, cls: 'efsp-coordinate-btn',
      enabled: true, title: `the flight has left ${nameOf(c.airspace)}: a re-entry needs a new transit (as ${c.positionId})`,
      run: () => { sendTransitOp(c.positionId, c.airspace, 'EndTransit', strip.flightDataId); } });
  }
  // crc-sync ADR 0136 (H156 MTB-Q2 b): a decline stays until the Position working the flight has read it.
  for (const c of acknowledgeableTransits(strip, getAllEfspAirspaces(), heldHere)) {
    items.push({ group: 'Start', key: `transit-ack-${c.airspace.airspaceId}`, label: `Acknowledge transit decline ${nameOf(c.airspace)}`, cls: 'efsp-coordinate-btn',
      enabled: true, title: `as ${c.positionId}`, run: () => { sendTransitOp(c.positionId, c.airspace, 'AcknowledgeTransit', strip.flightDataId); } });
  }

  // Flight
  if (acting) {
    items.push({ group: 'Flight', key: 'marsa', label: 'MARSA…', cls: 'efsp-marsa-btn', enabled: true,
      title: 'declare, or manage, military authority separating this flight from another',
      run: (anchor) => _openMarsaPopover(strip, anchor) });
  }
  // Formation (crc-sync docs/adr/0099): shown to a Position that holds the grant and owns this Strip.
  if (holdsFormationGrant(strip, getActingPositions())) {
    const flightData = getEfspFlightData(strip.flightDataId);
    const split = splitOffer(strip, flightData);
    if (split.ok || (flightData && flightData.identity && flightData.identity.flightSize >= 2)) {
      items.push({ group: 'Formation', key: 'split', label: 'Split…', cls: 'efsp-formation-btn', enabled: split.ok && !pendingIn,
        reason: split.ok ? answerFirst : split.reason, title: 'send part of this formation off with a new callsign and beacon code',
        run: (anchor) => _openSplitPopover(strip, anchor) });
    }
    const join = joinOffer(strip, getAllEfspStrips(), otherLiveStripsForFlightData(strip.flightDataId, strip.stripId));
    if (join.ok) {
      items.push({ group: 'Formation', key: 'join', label: 'Join formation…', cls: 'efsp-formation-btn', enabled: !pendingIn,
        reason: pendingIn ? answerFirst : '', title: 'this flight joins another of your formations and its Strip ends',
        run: (anchor) => _openJoinPopover(strip, anchor) });
    }
  }
  const record = getEfspCorrelationForStrip(strip);
  const correlation = correlationBadgeFor(strip);
  // H129 (live test T10): the ring is asked for here, not drawn on every selection. Listed while the flight has a
  // contact; disabled when that contact is outside this controller's picture.
  if (record && record.trackId && !(correlation && correlation.ambiguous)) {
    const inPicture = !!showOnMapTrackFor(strip);
    items.push({ group: 'Flight', key: 'show-on-map', label: 'Show on map', cls: 'efsp-show-on-map-btn', enabled: inPicture,
      reason: inPicture ? '' : 'outside your radar coverage', title: 'ring this flight on the map',
      run: () => { showStripOnMap(strip.stripId); } });
  }
  if (record && !(correlation && correlation.ambiguous)) {
    if (record.binding) {
      items.push({ group: 'Flight', key: 'unbind', label: 'Unbind', cls: 'efsp-correlation-btn', enabled: !!acting,
        title: 'give the contact back to the automatic matcher',
        run: () => _dispatchCorrelation(strip, { kind: 'UnbindTrack' }) });
    } else if (record.state === 'UNCORRELATED') {
      items.push({ group: 'Flight', key: 'bind', label: 'Bind…', cls: 'efsp-correlation-btn', enabled: !!acting,
        title: 'pick the contact this flight is',
        run: (anchor) => _openBindPopover(strip, anchor, null) });
    }
  }
  // crc-sync docs/adr/0146: the VFR strip's own actions, for its holder. The STARS handoff (initiate to a Position of the
  // Facility that works VFR strips; the receiver accepts from the track's menu), recall, a discrete code, and IFR in place.
  if (isVfrStrip(strip) && getActingPositions().includes(strip.ownerPositionId)) {
    for (const to of vfrHandoffTargets(strip)) {
      items.push({ group: 'Flight', key: `vfr-handoff-${to}`, label: `Hand off → ${to}`, cls: 'efsp-vfr-handoff-btn', enabled: true,
        title: `${to} accepts it; then change the pilot's frequency`, run: () => { initiateVfrHandoff(strip, to); } });
    }
    if (canRecallVfrHandoff(strip)) {
      items.push({ group: 'Flight', key: 'vfr-recall', label: `Recall handoff (${strip.vfrHandoff.toPositionId})`, cls: 'efsp-vfr-recall-btn',
        enabled: true, title: 'take the unanswered handoff back', run: () => { recallVfrHandoff(strip); } });
    }
    if (canAssignCode(strip, getEfspFlightData(strip.flightDataId))) {
      items.push({ group: 'Flight', key: 'vfr-code', label: 'Assign code', cls: 'efsp-vfr-code-btn', enabled: true,
        title: 'a discrete beacon code for this flight', run: () => { assignCode(strip); } });
    }
    if (canCancelFlightFollowing(strip, getEfspFlightData(strip.flightDataId))) {
      items.push({ group: 'Flight', key: 'vfr-cancel-ff', label: 'Cancel flight following', cls: 'efsp-vfr-cancel-ff-btn', enabled: true,
        title: 'squawk VFR: the code is released, the strip and the track stay', run: () => { cancelFlightFollowing(strip); } });
    }
    for (const t of ifrStripTypesAt(strip.ownerPositionId)) {
      items.push({ group: 'Flight', key: `vfr-to-ifr-${t.stripType}`, label: `IFR → ${t.label}`, cls: 'efsp-vfr-ifr-btn',
        enabled: !strip.vfrHandoff, reason: strip.vfrHandoff ? 'recall the handoff first' : '',
        title: 'the flight is IFR now: the same strip becomes an IFR strip (code, track and history kept)',
        run: () => { changeToIfr(strip, t.stripType); } });
    }
  }
  if (canCancelIfr(strip)) {
    const blockedBy = (strip.coordination && ['INITIATED', 'ACTIVE'].includes(strip.coordination.state)) ? 'the coordination exchange'
      : (strip.tofiCoordination && ['INITIATED', 'ACTIVE'].includes(strip.tofiCoordination.state)) ? 'the TOFI exchange' : null;
    items.push({ group: 'Flight', key: 'cancel-ifr', label: 'IFR cancelled → VFR', cls: 'efsp-cancel-ifr-btn', enabled: !blockedBy,
      reason: blockedBy ? `resolve ${blockedBy} first` : '',
      title: 'the pilot cancelled IFR: the same strip becomes a VFR strip, the IFR assignments end (code and track kept)',
      run: () => { cancelIfr(strip); } });
  }
  // crc-sync H136, docs/adr/0146: "RADAR SERVICE TERMINATED" (JO 7110.65BB para 5-1-9 a): the strip is dropped, its code
  // released and the contact untracked. Offered on a VFR strip its holder works.
  if (canTerminateRadarService(strip)) {
    const blockedBy = (strip.coordination && strip.coordination.state === 'INITIATED') ? 'an open coordination proposal'
      : (strip.tofiCoordination && ['INITIATED', 'ACTIVE'].includes(strip.tofiCoordination.state)) ? 'the TOFI exchange' : null;
    items.push({ group: 'Flight', key: 'terminate-radar-service', label: 'Radar service terminated', cls: 'efsp-terminate-btn',
      enabled: !blockedBy, reason: blockedBy ? `resolve ${blockedBy} first` : '',
      title: 'drop the Strip: code released, contact untracked',
      run: () => { terminateRadarService(strip); } });
  }
  if (_canConvertToArrival(strip)) {
    const blockedBy = (strip.coordination && strip.coordination.state === 'INITIATED') ? 'an open coordination proposal'
      : (strip.tofiCoordination && strip.tofiCoordination.state === 'INITIATED') ? 'an open TOFI proposal'
        : (strip.tofiCoordination && strip.tofiCoordination.state === 'ACTIVE') ? 'active tactical control' : null;
    const annotated = Object.keys(strip.annotations || {}).length > 0;
    const armed = _pendingConvertStripId === strip.stripId;
    items.push({ group: 'Flight', key: 'convert', label: armed ? 'Convert — press again' : 'Convert to Arrival →',
      cls: 'efsp-spawn-return-btn' + (annotated ? ' efsp-confirm-needed' : ''), enabled: !blockedBy,
      reason: blockedBy ? `resolve ${blockedBy} first` : '',
      title: annotated
        ? `Turn this Strip into its return ARRIVAL leg at ${strip.ownerPositionId}. Its ${Object.keys(strip.annotations).length} annotation(s) are archived and cleared from the working Strip — press twice.`
        : `Turn this Strip into its return ARRIVAL leg at ${strip.ownerPositionId} — same Strip, same flight data, no duplicate`,
      // Two presses when it would clear annotations: there is no undo. The
      // first relabels the item in place and keeps the menu open.
      run: (anchor, itemEl) => {
        if (annotated && _pendingConvertStripId !== strip.stripId) {
          _setPendingConvertStripId(strip.stripId);
          itemEl.textContent = 'Convert — press again';
          return false;
        }
        _setPendingConvertStripId(null);
        convertStripToArrival(strip);
      } });
  }

  // crc-sync docs/adr/0126: the tower's pattern, a local departure into closed traffic and a pattern aircraft departing it.
  for (const p of patternConversionsFor(strip, acting)) {
    const blockedBy = patternConversionBlockedBy(strip);
    items.push({ group: 'Flight', key: p.kind === 'JoinPattern' ? 'join-pattern' : 'leave-pattern', label: p.label, cls: 'efsp-pattern-btn',
      enabled: !blockedBy && !pendingIn, reason: blockedBy ? `resolve ${blockedBy} first` : (pendingIn ? answerFirst : ''),
      title: p.title, run: () => { sendEfspMutation(strip.ownerPositionId, strip, { kind: p.kind }); } });
  }

  const divert = divertOffer(strip);
  if (divert) {
    const canAct = !!acting && acting === strip.ownerPositionId;
    items.push({ group: 'Flight', key: 'divert', label: 'Divert…', cls: 'efsp-divert-btn', enabled: divert.enabled && canAct,
      reason: !divert.enabled ? divert.reason : (!canAct ? `you do not hold ${strip.ownerPositionId}` : ''),
      title: 'a new destination and a new clearance for this flight',
      run: (anchor) => _openDivertPopover(strip, anchor) });
  }

  // Final (H138 U10, crc-sync docs/adr/0117): an airfield final controller's calls on the ordinary Strip. Landed is the NLA,
  // so it is not repeated here; a once-only call already recorded stays listed, greyed, as the record.
  if (isParFinalStrip(strip)) {
    const holdsOwner = acting === strip.ownerPositionId;
    for (const t of parTerminals().filter(x => x.id !== 'LANDED')) {
      const recorded = parTerminalRecorded(strip, t);
      items.push({ group: 'Final', key: `par-${t.id.toLowerCase().replace(/_/g, '-')}`, label: t.label, cls: 'efsp-par-call-btn',
        enabled: holdsOwner && !recorded, reason: recorded ? 'recorded' : (!holdsOwner ? `you do not hold ${strip.ownerPositionId}` : ''),
        run: () => { sendEfspMutation(strip.ownerPositionId, strip, parTerminalOp(t)); } });
    }
    items.push({ group: 'Final', key: 'show-in-par', label: 'Show in PAR panel', cls: 'efsp-par-show-btn', enabled: true,
      title: 'draw this flight in the PAR panel', run: () => { showParFlight(strip.stripId); } });
  }

  // Carrier (crc-sync docs/adr/0156): Set callsign, Back to stack, the other lane, Abort to the Case II/III stack.
  // The Strip's own carrier and its lanes (DES-ROLES §4.3a); acting: this controller's Positions at that carrier.
  const carrier = carrierOfStrip(strip);
  const carrierActing = carrier ? getActingPositions(carrier.facilityId) : [];
  for (const c of carrierMenuItems(strip, { acting: carrierActing, shipCase: carrierCaseValue(carrier), flightCase: carrierFlightCase(strip), lanes: carrier ? carrierLanes(carrier.facilityId) : [] })) {
    items.push({ group: 'Carrier', key: c.key, label: c.label, cls: 'efsp-carrier-menu-btn', enabled: c.enabled, reason: c.reason || '',
      run: (anchor) => (c.form === 'callsign' ? openCarrierCallsignPopover(strip, anchor, c.as) : sendEfspMutation(c.as, strip, c.op)) });
  }

  // Strip
  // H139: the remarks text-box window, also where remarks are first written (an empty RMKS has no row to click).
  if (remarksEditable(strip)) {
    items.push({ group: 'Strip', key: 'remarks', label: 'Edit remarks…', cls: 'efsp-remarks-btn', enabled: true,
      title: 'show and edit the whole of this flight\'s remarks', run: (anchor) => { openRemarksPopover(strip, anchor); } });
  }
  if (acting) {
    items.push({ group: 'Strip', key: 'offset', label: strip.flags.offset ? 'Un-offset ⇤' : 'Offset ⇥', cls: 'efsp-offset-btn',
      enabled: true, title: 'Offset (cock)', run: () => { const acting = _dispatchGesture(strip, toggleOffset); noteEfspGesture('OFFSET', 'menu', acting); } });
  }
  return items;
}

/**
 * The menu's items with each group's items together, groups in the order they first appear (LT-UI finding, S-ARCH-49):
 * the builder adds by topic, so a group can recur after another (Flight's MARSA, then Formation, then Flight's Show on
 * map), and a heading per change printed "Flight" twice. Stable within a group.
 */
export function groupStripMenuItems(items) {
  const order = [];
  const byGroup = new Map();
  for (const item of items) {
    if (!byGroup.has(item.group)) { byGroup.set(item.group, []); order.push(item.group); }
    byGroup.get(item.group).push(item);
  }
  return order.flatMap(g => byGroup.get(g));
}

let _stripMenuHandle = null;

function _closeStripMenu() { if (_stripMenuHandle) _stripMenuHandle.close(); }

/** Opens (or, pressed again, closes) the Strip's ⋯ menu at `anchor`; the FINAL Bay line uses it, its racks being hidden. */
export function openStripMenu(strip, anchor) {
  const wasOpenHere = _stripMenuHandle && _stripMenuHandle.el.dataset.stripId === strip.stripId;
  _closeStripMenu();
  if (wasOpenHere) return; // the ⋯ button toggles
  strip = getEfspStrip(strip.stripId) || strip; // F-107: act on the live record
  const items = groupStripMenuItems(_stripMenuItems(strip));
  if (items.length === 0) return;

  const menu = _stripEl('div', 'efsp-strip-menu efsp-strip-menu-popover');
  menu.dataset.stripId = strip.stripId;
  menu.setAttribute('role', 'menu');
  let group = null;
  const buttons = [];
  for (const item of items) {
    if (item.group !== group) {
      group = item.group;
      menu.appendChild(_stripEl('div', 'efsp-strip-menu-group', group));
    }
    const btn = _stripEl('button', `efsp-strip-menu-item ${item.cls || ''}`, item.label);
    btn.setAttribute('role', 'menuitem');
    btn.dataset.stripAction = item.key;
    if (item.title) btn.title = item.title;
    if (!item.enabled) {
      btn.disabled = true;
      if (item.reason) {
        btn.title = item.reason;
        btn.appendChild(_stripEl('span', 'efsp-strip-menu-reason', item.reason));
      }
    } else {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        // Items that change the menu in place (Convert's first press) return false.
        const keepOpen = item.run(anchor, btn) === false;
        if (!keepOpen && _stripMenuHandle && _stripMenuHandle.el === menu) _closeStripMenu();
      });
      buttons.push(btn);
    }
    menu.appendChild(btn);
  }
  // Arrow keys move between the items that can be pressed; Esc is the panel's
  // own popover handler.
  menu.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const at = buttons.indexOf(document.activeElement);
    const next = e.key === 'ArrowDown' ? (at + 1) % buttons.length : (at - 1 + buttons.length) % buttons.length;
    if (buttons[next]) buttons[next].focus();
  });

  _stripMenuHandle = openPopover({
    el: menu, anchor, strip, focus: buttons[0] || null, onClose: () => { _stripMenuHandle = null; },
  });
}

export function _buildStripTools(strip) {
  const tools = _stripEl('div', 'efsp-strip-tools');
  if (_stripMenuItems(strip).length > 0) {
    const more = _stripEl('button', 'efsp-sbtn efsp-sbtn-icon efsp-strip-menu-btn', '⋯');
    more.title = 'More actions';
    more.setAttribute('aria-haspopup', 'menu');
    more.addEventListener('click', (e) => { e.stopPropagation(); openStripMenu(strip, more); });
    more.addEventListener('pointerdown', (e) => e.stopPropagation());
    tools.appendChild(more);
  }
  _appendExpandButton(tools, strip);
  _appendDropButton(tools, strip);
  return tools;
}

// ── Assembly ───────────────────────────────────────────────────────────────
