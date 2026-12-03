'use strict';

// NewCode (V26-PLAN-1 Task 2b, human 2026-12-03): the controller asks for a new random code. The flight's code is
// released (it waits 60 min, code-allocator.js) and a random auto-assignable one is drawn in its place. The client sends
// it when Block 5 is emptied and Enter pressed on an IFR Strip (no button, no menu entry); on a VFR Strip the same gesture
// is CancelFlightFollowing (docs/adr/0146), and NewCode is refused there. Held by whoever may edit the beacon block: the SetBlock grant, the Strip's
// owner, the Block visible at the Facility, never on a Case I carrier flight (no radar service, docs/adr/0156).
// Not undone (docs/adr/0100 §1), as AssignCode: the old code may already be read back by the pilot.

const { BLOCK_MAPS, CARRIER_RADAR_SERVICE_BLOCKS } = require('../../block-map');
const { isCarrierStrip, flightCaseOf } = require('../../carrier/strip-types');
const { isVfrStrip } = require('../../vfr');

const BEACON_PATH = 'identity.beaconAssigned';

/** The Block that shows this strip type's beacon code, or null when it has none. */
function beaconBlockOf(stripType) {
  const map = BLOCK_MAPS[stripType] || {};
  return Object.keys(map).find((id) => map[id].target && map[id].target.path === BEACON_PATH) || null;
}

function _applyNewCode(ctx, strip, op, meta) {
  if (strip.state === 'DROPPED') return { ok: false, reason: 'VALIDATION_ERROR', detail: 'this strip is dropped', strip };
  // A VFR flight gets a code from StartFlightFollowing or CODE (AssignCode) and gives it back with CancelFlightFollowing
  // (docs/adr/0146); an emptied Block 5 on a VFR strip is that, never NewCode.
  if (isVfrStrip(strip)) return { ok: false, reason: 'VALIDATION_ERROR', detail: 'a VFR strip gets its code from CODE, not NEW CODE', strip };
  const blockId = beaconBlockOf(strip.stripType);
  if (!blockId || !ctx.rules.isBlockVisible(strip.stripType, blockId)) {
    return { ok: false, reason: 'VALIDATION_ERROR', detail: `no beacon code Block on ${strip.stripType} at this Facility`, strip };
  }
  if (isCarrierStrip(strip) && CARRIER_RADAR_SERVICE_BLOCKS.includes(blockId) && flightCaseOf(strip, ctx.rules) === 'I') {
    return { ok: false, reason: 'VALIDATION_ERROR', detail: 'Case I: no radar service', strip };
  }
  const r = ctx.flightDataStore.drawNewCode(strip.flightDataId, { by: meta.by });
  if (!r.ok) return { ok: false, reason: r.reason, detail: r.detail, strip };
  ctx.state.bump(strip, meta.by); // one rev to key the ack and the broadcast off, as SetBlock does
  return { ok: true, strip, flightData: r.flightData, assignedCode: r.code, releasedCode: r.releasedCode };
}

module.exports = {
  kind: 'NewCode',
  undo: 'none',
  authorize: (ctx, actingPositionId) => (ctx.rules.canMutate(actingPositionId, 'SetBlock') ? null : { ok: false, reason: 'PERMISSION_DENIED' }),
  auditFields: (ctx, result) => ({ tail: { assignedCode: result.assignedCode, releasedCode: result.releasedCode } }),
  apply: (ctx, strip, op, meta) => _applyNewCode(ctx, strip, op, meta),
};
