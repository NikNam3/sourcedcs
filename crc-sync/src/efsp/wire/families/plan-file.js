'use strict';

// OPS files a stereo route (docs/wip/DES-STEREO.md §5): one DD1801 in the SOT's flight-plans.dd1801, built from the SOT's
// routes.stereo record, which then posts where every filed plan posts (flight-runtime/plans/post.js).
//   efsp-plan-file { clientMutationId, actingPositionId, callsign, aircraft, stereo, at? }
//     `aircraft` is Block 3 as typed (`F16`, `2/F16`, `2/F16/M`: aircraft-data.js parseAircraftData), `at` a mission
//     time hhmm (the instant nearest now, grammar/time.js), none = now.
// The gate is a hat the session works at the acting Position, Primary or covering it, as the strips' wire reads hats
// (flight-runtime/staffing.js hatsOf), then the facility file's `file` list (MAY_NOT_FILE); the rest
// is `applyAsync`: the ack waits for the SOT, and carries the plan's id. Refusals made here, before the SOT: the message
// shape (VALIDATION_ERROR), no routes answer or no SOT (SOT_UNAVAILABLE), a name the routes lack (UNKNOWN_STEREO) or do
// not offer (STEREO_INACTIVE). The SOT's own (an open plan holds the callsign) come back with its words (sot-outcome.js).
// The snapshot carries the offered routes (`stereoRoutes`); a change of them is efsp-stereo-delta (efsp/index.js).

const { parseAircraftData } = require('../../aircraft-data');
const { hhmmToMs } = require('../../../flight/grammar/time.js');
const { stereoPlan } = require('../../../flight-runtime/plans/file-stereo.js');
const { outcomeOf } = require('../../sot-outcome');

/** DD1801 field 7: two to seven letters or digits, a letter first. */
const CALLSIGN_RE = /^[A-Z][A-Z0-9]{1,6}$/;

const refuse = (reason, detail) => ({ ok: false, reason, detail, unaudited: true });
const text = (x) => (typeof x === 'string' ? x.trim().toUpperCase() : '');

/** `{ filing }` from the message's fields, or `{ refusal }`. */
function read(ctx, msg) {
  const callsign = text(msg.callsign);
  if (!CALLSIGN_RE.test(callsign)) return { refusal: refuse('VALIDATION_ERROR', `${callsign || 'no callsign'}: a callsign is 2 to 7 letters or digits`) };
  const aircraft = parseAircraftData(msg.aircraft);
  if (!aircraft.ok) return { refusal: refuse('VALIDATION_ERROR', aircraft.detail) };
  const stereo = text(msg.stereo);
  if (!stereo) return { refusal: refuse('VALIDATION_ERROR', 'no stereo route named') };
  let atMs = null;
  if (msg.at !== undefined && msg.at !== null && msg.at !== '') {
    atMs = hhmmToMs(String(msg.at), ctx.clock.now());
    if (atMs === null) return { refusal: refuse('VALIDATION_ERROR', `${msg.at} is not a time: hhmm`) };
  }
  return { filing: { callsign, aircraft, stereo, atMs } };
}

async function applyAsync(ctx, session, msg) {
  const { filing, refusal } = read(ctx, msg);
  if (refusal) return refusal;
  const routes = ctx.stereoRoutes;
  if (!ctx.sot || !routes.answered()) return refuse('SOT_UNAVAILABLE', 'no stereo routes from the SOT');
  const record = routes.byName(filing.stereo);
  if (!record) return refuse('UNKNOWN_STEREO', filing.stereo);
  if (record.active !== true) return refuse('STEREO_INACTIVE', filing.stereo);
  const user = { sub: session.user.sub, name: session.controllerId };
  const plan = stereoPlan(record, { ...filing, user, wallNow: ctx.wallClock.now(), missionNow: ctx.clock.now() });
  let answer;
  try { answer = await ctx.sot.send('flight-plans', 'dd1801', { op: 'file', plan }, user); } catch (err) {
    answer = { ok: false, status: 0, error: (err && err.message) || 'send failed' };
  }
  const outcome = outcomeOf(answer);
  return outcome.ok ? { ...outcome, id: answer.result?.id ?? null } : outcome;
}

module.exports = {
  type: 'efsp-plan-file',
  ackType: 'efsp-plan-file-ack',
  replayKind: 'planFile',
  snapshotKey: 'stereoRoutes',
  subject: (msg) => ({ stereo: msg.stereo }),
  head: (ctx, msg) => ({ facilityId: ctx.directory.facilityOf(msg.actingPositionId) ?? null }),
  store: (ctx) => ctx.stereoRoutes,
  noStore: 'no stereo routes',

  gate: (ctx, session, msg) => (ctx.hatsOf(session.controllerId).includes(msg.actingPositionId) ? null
    : { reason: 'NOT_HOLDING_POSITION', detail: `you do not work ${msg.actingPositionId}` }),
  permit: (ctx, msg) => (ctx.directory.mayFile(msg.actingPositionId) ? null : refuse('MAY_NOT_FILE', msg.actingPositionId)),

  applyAsync,
  rememberId: (result) => result.id ?? null,
  fromCached: (ctx, cached) => cached,
  persistWhen: () => false,
  ack: (result) => (result.ok ? { planId: result.id } : { reason: result.reason, detail: result.detail }),
  broadcasts: () => ({}),

  snapshot: (ctx) => ctx.stereoRoutes.active(),
};
