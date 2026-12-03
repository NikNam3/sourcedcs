'use strict';

const { carrierDelta } = require('../frames');
const { facilityOfMessage } = require('../message-facility');

/**
 * The carrier a message acts on (DES-ROLES §4.3a): its acting Position's carrier Facility's hull. A message may name its
 * `hullId`: that hull must be the acting Position's own carrier (another carrier's is FACILITY_MISMATCH), and an unknown one
 * is left to the store (NOT_FOUND). A Position of a Facility with no hull acts on no carrier.
 * @returns {{facilityId:string, hullId:string|null} | {refusal:{reason:string, detail:string}}}
 */
function carrierOfMessage(ctx, msg) {
  const r = facilityOfMessage(ctx, msg);
  if (r.refusal) return r;
  const home = r.facilityId;
  const own = ctx.carrierStore.hullOfFacility(home);
  if (msg.hullId) {
    const of = ctx.carrierStore.facilityOfHull(msg.hullId);
    if (of && of !== home) {
      return { refusal: { reason: 'FACILITY_MISMATCH', detail: `${msg.actingPositionId} is a Position of ${home}; hull ${msg.hullId} is ${of}'s` } };
    }
    return { facilityId: home, hullId: msg.hullId };
  }
  return { facilityId: home, hullId: own };
}

/**
 * Carrier ops (docs/adr/0074; guide §9.12): the recovery Case, the Marshal
 * stack and the altimeter. A SEVENTH dispatch path, for the reason the MARSA one
 * exists: the record targets a SHIP, not a Strip, so there is no stripId, no
 * Strip baseRev and no Strip-owner check. Authority is permission.js's
 * one-parameter predicates inside the store (PriFly owns the Case, the Marshal
 * the stack), plus the session binding every dispatch path carries
 * (docs/adr/0029): the session must be PRIMARY at the acting Position, at its
 * Facility, whose hull the op acts on (a hull has exactly one Facility, DES-ROLES §4.3a).
 */
/** The ack's hull view: the hull the message acted on, or null (an unknown hull, or a refusal before the carrier is known). */
function _viewFor(ctx, msg) {
  const c = msg && msg.actingPositionId ? carrierOfMessage(ctx, msg) : { hullId: msg && msg.hullId };
  return c.hullId ? ctx.carrierStore.view(c.hullId) : null;
}

module.exports = {
  type: 'efsp-carrier-mutation',
  ackType: 'efsp-carrier-ack',
  deltaType: 'efsp-carrier-delta',
  replayKind: 'carrier',
  snapshotKey: 'carriers',
  subject: (msg) => ({ hullId: msg.hullId }),
  store: (ctx) => ctx.carrierStore,
  noStore: 'no carrier store',

  gate: 'primary-at-facility',
  facilityOf: (ctx, msg) => {
    const c = carrierOfMessage(ctx, msg);
    if (c.refusal) return c;
    // No carrier at the acting Position's Facility: it holds no carrier Position, which is the answer it always had.
    return c.hullId ? c.facilityId : { refusal: { reason: 'NOT_HOLDING_POSITION', detail: `you are not Primary at a carrier Position — ${msg.actingPositionId} is ${c.facilityId}'s` } };
  },
  notHolding: (msg) => `you are not Primary at ${msg.actingPositionId} — select it before acting on the carrier`,

  apply: (ctx, session, msg) => ctx.carrierStore.apply({ clientMutationId: msg.clientMutationId, hullId: carrierOfMessage(ctx, msg).hullId, baseRev: msg.baseRev, op: msg.op }, msg.actingPositionId, session.controllerId),
  rememberId: (result, msg) => msg.hullId || null,
  // The Case and the stack decide every carrier Strip's NLA (Commence or To
  // pattern, and which lane): re-state the ones whose status moved, as
  // the sweep does for a clock-driven change (nla-status-monitor.js).
  after: (ctx) => { if (ctx.nlaStatusMonitor) ctx.nlaStatusMonitor.tick(); },
  fromCached: (ctx, cached) => cached,
  ack: (result, ctx, msg) => ({
    carrier: _viewFor(ctx, msg), reason: result.reason, detail: result.detail,
    changed: result.ok ? result.changed : undefined, carrierSeq: ctx.carrierStore.currentSeq, carrierEpoch: ctx.carrierStore.epoch,
  }),
  // One delta carrying the whole hull record: a Case change reaches every
  // client as ONE message and each re-renders every carrier Strip from it
  // (WP7A bullet 3, "at once").
  broadcasts: (result, ctx) => ({ carrier: carrierDelta(ctx.carrierStore) }),

  // The carrier's hull record(s) with the derived stack and the banner
  // (docs/adr/0074), sent whole; no efsp-resync branch, as for MARSA.
  snapshot: (ctx) => ctx.carrierStore ? ctx.carrierStore.getAll() : [],
};
