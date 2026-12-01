'use strict';

const { sfaProblem, nextSfaKey, isSfaKey } = require('../../sfa-frequencies');
const { splitKey } = require('../../frequency-config');
const { outcomeOf, sendOwnChange } = require('../../frequency-send');
const { atisBandProblem } = require('../../../atis-frequencies');

const opOf = (msg) => (msg.op && typeof msg.op === 'object' ? msg.op : {});

// The frequency ops are changes to the SOT's frequencies.all (docs/adr/0171, docs/wip/DES-SSOT-P05-FREQ.md §5.3):
//   SetFrequency { key, mhz }        put on an existing key    { op: 'put', key, record: { mhz }, expect: 'present' }
//   AddFrequency { key, mhz }        put on a new key          { op: 'put', key, record: { mhz }, expect: 'absent' }
//   AddFrequency { sfa: true, mhz }  the next free SFA service of the acting Facility's pool, expect 'absent' (§5.2a)
//   RemoveFrequency { key }          { op: 'delete', key }
// ResetFrequency and the table's `positionId`/`label`/`rackId` forms are gone.
const OP_KINDS = Object.freeze(['SetFrequency', 'AddFrequency', 'RemoveFrequency']);
const OLD_FORM = Object.freeze(['positionId', 'label', 'rackId']);

// crc-sync's own refusals are marked `unaudited`: the metrics tap writes them to the Mutation log (docs/adr/0083).
// The SOT's refusals are the SOT's: crc-sync acks them and logs nothing.
const refuse = (reason, detail) => ({ ok: false, reason, detail, unaudited: true });

/** The Facility of a Position (its ids are unique across Facilities, docs/adr/0132 §1), or null. */
function homeOf(facilityConfig, positionId) {
  return facilityConfig.getFacilityIds().find(f => facilityConfig.getPositionSet(f).includes(positionId)) || null;
}

/**
 * The change one op sends, `{ key, body }`, or `{ refusal }`. Order (§5.3): the op's form, the key's owner in the
 * acting Position's Facility's frequencyOwners (else FACILITY_MISMATCH, docs/adr/0138 §3), the SFA rules, then the
 * ATIS band rule (atis-frequencies.js's atisBandProblem).
 */
function plan(ctx, msg) {
  const op = opOf(msg);
  if (!OP_KINDS.includes(op.kind) || OLD_FORM.some(k => op[k] !== undefined)) return { refusal: refuse('VALIDATION_ERROR', 'unknown frequency op') };
  const { facilityConfig } = ctx;
  const home = homeOf(facilityConfig, msg.actingPositionId);
  if (!home) return { refusal: refuse('FACILITY_MISMATCH', `${msg.actingPositionId} is no Position of any Facility`) };
  const config = facilityConfig.getFacilityConfig(home);
  const sfa = facilityConfig.getSingleFrequencyApproach(home);
  const sfaAdd = op.kind === 'AddFrequency' && op.sfa === true;
  let key = op.key;
  if (sfaAdd) {
    if (op.key !== undefined) return { refusal: refuse('VALIDATION_ERROR', 'an SFA frequency is added with { sfa: true, mhz }: crc-sync names its key') };
    if (!sfa) return { refusal: refuse('NOT_FOUND', `${home} has no single frequency approach`) };
    const pool = config.singleFrequencyApproach.pool;
    key = nextSfaKey(sfa.pool, pool.servicePrefix, pool.uses);
  }
  const split = splitKey(key);
  if (!split) return { refusal: refuse('VALIDATION_ERROR', `key ${JSON.stringify(key)} is not <owner>/<service>`) };
  if (!(config.frequencyOwners || []).includes(split.owner)) {
    return { refusal: refuse('FACILITY_MISMATCH', `${key}: ${split.owner} is not one of ${home}'s frequency owners; set it from a Position of its own Facility`) };
  }
  if (sfaAdd || isSfaKey(home, key, facilityConfig)) {
    const problem = sfaProblem({ facilityId: home, op, pool: sfa.pool, inUse: ctx.serviceFrequencies.inUse });
    if (problem) return { refusal: refuse(problem.reason, problem.detail) };
  }
  if (op.kind === 'RemoveFrequency') return { key, body: { op: 'delete', key } };
  const bandProblem = atisBandProblem(key, op.mhz); // docs/adr/0158 §5: a VHF ATIS stays in the VHF band on this path too
  if (bandProblem) return { refusal: refuse('VALIDATION_ERROR', bandProblem) };
  return { key, body: { op: 'put', key, record: { mhz: op.mhz }, expect: op.kind === 'SetFrequency' ? 'present' : 'absent' } };
}

/**
 * Sends the op's change and resolves with the SOT's answer as an outcome, `id` the key (frequency-send.js, which also
 * keeps the hand-change warning right).
 */
async function applyAsync(ctx, session, msg) {
  const planned = plan(ctx, msg);
  if (planned.refusal) return { ...planned.refusal, id: opOf(msg).key };
  const { key, body } = planned;
  const answer = await sendOwnChange(ctx.serviceFrequencies, key, body, { sub: session.controllerId, name: session.controllerId });
  return { ...outcomeOf(answer), id: key };
}

/**
 * The station frequencies (docs/adr/0171): the gate is "Primary somewhere" (correlation's), the rest is `applyAsync`
 * (wire/skeleton.js): the round trip settles when the SOT answers. The ack carries the key and no row, and the round
 * trip broadcasts nothing: the delta follows the re-read of each answer (service-frequencies.js, index.js). Nothing is
 * persisted here (`persistWhen`): the SOT keeps the frequencies.
 */
module.exports = {
  type: 'efsp-frequency-mutation',
  ackType: 'efsp-frequency-ack',
  deltaType: 'efsp-frequency-delta',
  replayKind: 'frequency',
  snapshotKey: 'frequencies',
  opKinds: OP_KINDS,
  subject: (msg) => ({ facilityId: msg.facilityId, key: opOf(msg).key }),
  head: (ctx, msg) => ({ facilityId: msg.facilityId || null }),
  store: (ctx) => ctx.serviceFrequencies,
  noStore: 'no frequencies',

  gate: 'primary-somewhere',
  notHolding: (msg) => `you are not Primary at ${msg.actingPositionId} — sign on to a Position before setting frequencies`,

  applyAsync,
  rememberId: (result) => result.id || null,
  fromCached: (ctx, cached) => cached,
  persistWhen: () => false,
  ack: (result) => ({ ...(result.id ? { key: result.id } : {}), reason: result.reason, detail: result.detail }),
  broadcasts: () => ({}),

  snapshot: (ctx) => (ctx.serviceFrequencies ? ctx.serviceFrequencies.getAll() : []),
};
