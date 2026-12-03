'use strict';

const { stripScope, retireScope, union, callsignOf } = require('../../undo/scopes');
const { placeByRule } = require('../rule-rack');

function _applyMoveStrip(ctx, strip, op, by) {
  // A drop on a Bay tab names no Rack: the rule places it (board/rule-rack.js), refused after the state check below.
  const known = ctx.placement.requireKnownBay(op.bayId, strip);
  if (known) return known;
  const placed = placeByRule(ctx, strip, op);
  op = placed.op;
  const bayCheck = placed.refusal ? null : ctx.placement.requireKnownBay(op.bayId, strip, op.rackId);
  if (bayCheck) return bayCheck;
  const check = ctx.placement.validateBayImpliedTransition(strip, op.bayId, op.rackId);
  if (!check.ok) return { ok: false, reason: check.reason, detail: check.detail, strip };
  if (placed.refusal) return placed.refusal;
  const full = ctx.placement.bayFullRefusal(op.bayId, strip);
  if (full) return { ok: false, reason: full.reason, detail: full.detail, strip };
  const noFrequency = ctx.placement.sfaRackRefusal(op.bayId, op.rackId, strip);
  if (noFrequency) return { ok: false, reason: noFrequency.reason, detail: noFrequency.detail, strip };

  strip.bayId = op.bayId;
  strip.rackId = op.rackId;
  strip.orderKey = ctx.placement.resolveOrderKey(op.bayId, op.rackId, op.afterStripId || null, op.beforeStripId || null, strip.stripId);
  if (check.impliedState && check.impliedState !== strip.state) strip.state = check.impliedState;
  const flightDataResult = ctx.assignSfaFrequency(strip, by);

  ctx.state.bump(strip, by);
  return { ok: true, strip, flightData: flightDataResult ? flightDataResult.flightData : undefined };
}

module.exports = {
  kind: 'MoveStrip',
  // docs/adr/0100: a drag (and the SFA frequency a frequency Rack assigns).
  undo: {
    label: (op, strip, ctx) => `Move ${callsignOf(ctx, strip)}`,
    scope: (ctx, strip) => stripScope(ctx, strip),
  },
  apply: (ctx, strip, op, meta) => _applyMoveStrip(ctx, strip, op, meta.by),
};
