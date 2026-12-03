'use strict';

// The Rack a MoveStrip or TransferStrip lands on when it names none (human ruling 2026-12-03, option b): a drop on a
// Bay or Position tab, which is no Rack. The rule a system placement uses (Placement#placementRack), without its
// first-Rack fallback, so it is never a silent pick:
//   1. the Bay's only Rack;
//   2. on an SFA frequency Bay (`view: 'sfa-freqs'`), the Rack of the flight's working frequency (the Rack IS it, sfa.js);
//   3. in a Bay whose Racks are runway ends, the end the flight data names, else the active end (runway-status.js);
//   4. else a refusal naming the Racks. A Rack the op names is the op's (Placement#requireKnownBay checks it).
// CreateStrip always names its Rack. The ops: board/ops/move-strip.js, board/ops/transfer-strip.js.
//
// A drop on a Position tab names no Bay either (ruling 2026-12-03): a TransferStrip with no `bayId` goes to the
// receiver's Bay for the state the Strip arrives in (bayByRule), then the Rack by the rule above. A MoveStrip names its Bay.

const { runwayRackDecided } = require('../runway-status');
const { callsignOf } = require('../undo/scopes');

/** True when the op names no Rack (the key is absent or null). */
function namesNoRack(op) {
  return op.rackId === undefined || op.rackId === null;
}

/**
 * @param {object} ctx the op context (`rules`, `placement`, `flightDataStore`)
 * @returns {{rackId: string}|{refused: string}}
 */
function rackByRule(ctx, strip, bayId) {
  const bay = ctx.rules.bayDescriptor(bayId);
  const rackIds = (bay && bay.rackIds) || [];
  if (rackIds.length === 1) return { rackId: rackIds[0] };
  if (!rackIds.length) return { refused: `${bayId} has no Rack` };
  const choose = `drop the Strip on one of ${rackIds.join(', ')}`;
  const flightData = strip && strip.flightDataId ? ctx.flightDataStore.getFlightData(strip.flightDataId) : null;
  const who = callsignOf(ctx, strip) || 'the flight';
  if (bay.view === 'sfa-freqs') {
    const mhz = flightData && flightData.comms ? flightData.comms.workingFrequencyMhz : null;
    if (mhz == null) return { refused: `${who} has no SFA frequency: ${choose}` };
    const rackId = ctx.rules.sfaRackFor(bayId, mhz);
    if (rackId && rackIds.includes(rackId)) return { rackId };
    return { refused: `${who}'s frequency ${mhz} has no Rack in ${bayId}: ${choose}` };
  }
  const view = ctx.placement.runwayStatusView();
  if (view && rackIds.some(r => view.rackEnds && view.rackEnds[r])) {
    const rackId = runwayRackDecided(strip, flightData, view, bay);
    if (rackId) return { rackId };
    return { refused: `no runway for ${who} (none filed, no active runway): ${choose}` };
  }
  return { refused: `${bayId} has Racks ${rackIds.join(', ')}: drop the Strip on one of them` };
}

/**
 * The receiving Position's Bay for a TransferStrip that names none (a drop on a Position tab): its strip-type Bay
 * (`holdsStripType`); else the Bay implying the state the Strip arrives in: its NLA step when that step hands it to
 * this Position (a taxiing departure to LC's runway queue), a strip-type conversion into one of its Bays (PAR's missed
 * approach to AP), else its state now (an arrival handed to tower, to LC's arrivals). transferTargetFor picks among the
 * Bays implying it (the SFA frequency Bay when the flight is on one). Never a Bay implying another state, nor the
 * coordination Bay: no such Bay is a refusal.
 * @returns {{bayId: string}|{refused: string}}
 */
function bayByRule(ctx, strip, toPositionId) {
  const stripTypeBay = ctx.placement.stripTypeBayFor(strip, toPositionId);
  if (stripTypeBay) return { bayId: stripTypeBay.bayId };
  const states = [];
  const flightData = strip.flightDataId ? ctx.flightDataStore.getFlightData(strip.flightDataId) : null;
  const nla = ctx.rules.computeNla(strip, flightData, ctx.clock.now(), ctx.placement.nlaCtx(strip));
  const receivers = !nla ? [] : Array.isArray(nla.transferChoices) ? nla.transferChoices : nla.transferTo ? [nla.transferTo] : [];
  if (nla && nla.toState && receivers.includes(toPositionId)) states.push(nla.toState);
  for (const bay of ctx.rules.baysFor(toPositionId) || []) {
    const conversion = ctx.rules.conversionFor(strip, bay.bayId);
    if (conversion && conversion.toState) states.push(conversion.toState);
  }
  states.push(strip.state);
  for (const state of states) {
    const target = ctx.placement.transferTargetFor(toPositionId, state, strip);
    if (target && target.bay.impliesState === state) return { bayId: target.bay.bayId };
  }
  const who = callsignOf(ctx, strip) || 'the flight';
  return { refused: `${toPositionId} has no Bay for ${who} (${strip.stripType} ${strip.state}): drop the Strip on one of its Bay tabs` };
}

/**
 * The op with the rule's Rack when it names none, and the refusal (an op result) when no rule decides. The caller
 * returns the refusal only after its own Bay and state checks, so a Strip that may not go in the Bay at all is told
 * that first.
 * @returns {{op: object, refusal: object|null}}
 */
function placeByRule(ctx, strip, op) {
  if (op.kind === 'TransferStrip' && (op.bayId === undefined || op.bayId === null) && op.toPositionId) {
    const bay = bayByRule(ctx, strip, op.toPositionId);
    if (bay.refused) return { op, refusal: { ok: false, reason: 'VALIDATION_ERROR', detail: bay.refused, strip } };
    op = { ...op, bayId: bay.bayId };
  }
  if (!namesNoRack(op)) return { op, refusal: null };
  const got = rackByRule(ctx, strip, op.bayId);
  if (got.rackId) return { op: { ...op, rackId: got.rackId }, refusal: null };
  return { op, refusal: { ok: false, reason: 'VALIDATION_ERROR', detail: got.refused, strip } };
}

module.exports = { rackByRule, bayByRule, placeByRule, namesNoRack };
