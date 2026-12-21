'use strict';

// The station frequencies' change message (docs/adr/0171, docs/wip/DES-SSOT-P05-FREQ.md §5.3): a request/answer wire like
// the airspace's (src/airspace/wire.js), answered once the SOT has answered.
//   efsp-frequency-mutation { clientMutationId, facilityId, actingPositionId, op }
//   efsp-frequency-ack      { clientMutationId, facilityId, key, ok, refusal?: { code, detail } }, to the sender alone
// The ops are changes to the SOT's frequencies.all:
//   SetFrequency { key, mhz }        put on an existing key    { op: 'put', key, record: { mhz }, expect: 'present' }
//   AddFrequency { key, mhz }        put on a new key          { op: 'put', key, record: { mhz }, expect: 'absent' }
//   AddFrequency { sfa: true, mhz }  the next free SFA service of the acting Facility's pool, expect 'absent' (§5.2a)
//   RemoveFrequency { key }          { op: 'delete', key }; never a Position's own service (a key any facility file's
//                                    positionServices names): its frequency is changed instead
// An ATIS key (<ICAO>/ATIS, <ICAO>/ATIS-VHF) is refused by all three: the airport panel is its only editor
// (atis-frequencies.js). The acting Position must be one the session works (flight-runtime/staffing.js hatsOf: Primary or
// covering it), as on every other wire. The ack carries no row: the delta follows the re-read of the SOT's answer
// (service-frequencies.js, efsp/index.js).

const { sfaProblem, nextSfaKey, isSfaKey } = require('./sfa-frequencies');
const { splitKey } = require('./frequency-config');
const { sendOwnChange } = require('./frequency-send');
const { outcomeOf } = require('./sot-outcome');
const { refused } = require('./refusals');
const { isAtisKey } = require('../atis-frequencies');
const { answerFrame } = require('../wire/answer');
const { createAnsweredOnce } = require('../wire/replay');

const MESSAGE = 'efsp-frequency-mutation';
const ACK = 'efsp-frequency-ack';
const OP_KINDS = Object.freeze(['SetFrequency', 'AddFrequency', 'RemoveFrequency']);
// The fields of the old rack ops (by Position, label or rack id): such an op is refused, not read as a key op.
const OLD_FORM = Object.freeze(['positionId', 'label', 'rackId']);

const opOf = (msg) => (msg.op && typeof msg.op === 'object' ? msg.op : {});

/** The Facility of a Position (its ids are unique across Facilities, docs/adr/0132 §1), or null. */
function homeOf(facility, positionId) {
  return facility.getFacilityIds().find(f => facility.getPositionSet(f).includes(positionId)) || null;
}

/** The Positions, of every Facility, whose positionServices name `key`. */
function positionsWorking(facility, key) {
  const out = [];
  for (const f of facility.getFacilityIds()) {
    const services = facility.getFacilityConfig(f).positionServices || {};
    for (const [positionId, keys] of Object.entries(services)) if (Array.isArray(keys) && keys.includes(key)) out.push(positionId);
  }
  return out;
}

/**
 * The change one op sends, `{ key, body }`, or `{ outcome }` (a refusal). Order (§5.3): the op's form, an ATIS key, the
 * key's owner in the acting Position's Facility's frequencyOwners (else FACILITY_MISMATCH, docs/adr/0138 §3), the SFA
 * rules, then on a remove a Position's own service.
 */
function plan({ facility, serviceFrequencies }, msg) {
  const op = opOf(msg);
  const no = (code, detail) => ({ outcome: refused(code, detail) });
  if (!OP_KINDS.includes(op.kind) || OLD_FORM.some(k => op[k] !== undefined)) return no('VALIDATION_ERROR', 'unknown frequency op');
  const home = homeOf(facility, msg.actingPositionId);
  if (!home) return no('FACILITY_MISMATCH', `${msg.actingPositionId} is no Position of any Facility`);
  const config = facility.getFacilityConfig(home);
  const sfa = facility.getSingleFrequencyApproach(home);
  const sfaAdd = op.kind === 'AddFrequency' && op.sfa === true;
  let key = op.key;
  if (sfaAdd) {
    if (op.key !== undefined) return no('VALIDATION_ERROR', 'an SFA frequency is added with { sfa: true, mhz }: crc-sync names its key');
    if (!sfa) return no('NOT_FOUND', `${home} has no single frequency approach`);
    const pool = config.singleFrequencyApproach.pool;
    key = nextSfaKey(sfa.pool, pool.servicePrefix, pool.uses);
  }
  const split = splitKey(key);
  if (!split) return no('VALIDATION_ERROR', `key ${JSON.stringify(key)} is not <owner>/<service>`);
  if (isAtisKey(key)) return no('VALIDATION_ERROR', `${key} is an ATIS frequency: set it on the APRT panel`);
  if (!(config.frequencyOwners || []).includes(split.owner)) {
    return no('FACILITY_MISMATCH', `${key}: ${split.owner} is not one of ${home}'s frequency owners; set it from a Position of its own Facility`);
  }
  if (sfaAdd || isSfaKey(home, key, facility)) {
    const problem = sfaProblem({ facilityId: home, op, pool: sfa.pool, inUse: serviceFrequencies.inUse });
    if (problem) return { outcome: { ok: false, refusal: problem } };
  }
  if (op.kind === 'RemoveFrequency') {
    const working = positionsWorking(facility, key);
    if (working.length) return no('VALIDATION_ERROR', `${key} is worked by ${working.join(' ')}: only a service no Position works is removed; change its frequency instead`);
    return { key, body: { op: 'delete', key } };
  }
  return { key, body: { op: 'put', key, record: { mhz: op.mhz }, expect: op.kind === 'SetFrequency' ? 'present' : 'absent' } };
}

/**
 * @param {object} d
 * @param {object} d.facility the kept facility getters (kept-facility.js)
 * @param {object} d.serviceFrequencies service-frequencies.js
 * @param {(controllerId: string) => string[]} d.hatsOf the Positions a controller works (flight-runtime/staffing.js)
 * @param {{ now() }} d.wallClock the replay window's clock
 * @returns {{ handles(type): boolean, handle(session, msg): Promise<object> }}
 */
function createFrequencyWire({ facility, serviceFrequencies, hatsOf, wallClock }) {
  const answerOnce = createAnsweredOnce({ wallClock });

  /** The outcome, with the key it was about. */
  async function change(session, msg) {
    if (!hatsOf(session.controllerId).includes(msg.actingPositionId)) {
      return { ...refused('NOT_HOLDING_POSITION', `you do not work ${msg.actingPositionId}: sign on to a Position before setting frequencies`), key: opOf(msg).key ?? null };
    }
    const planned = plan({ facility, serviceFrequencies }, msg);
    if (planned.outcome) return { ...planned.outcome, key: opOf(msg).key ?? null };
    const answer = await sendOwnChange(serviceFrequencies, planned.key, planned.body, { sub: session.controllerId, name: session.controllerId });
    return { ...outcomeOf(answer), key: planned.key };
  }

  return {
    handles: (type) => type === MESSAGE,
    async handle(session, msg) {
      const id = typeof msg.clientMutationId === 'string' ? msg.clientMutationId : null;
      const outcome = await answerOnce(session.controllerId, id, () => change(session, msg));
      return answerFrame(ACK, id, outcome, { facilityId: msg.facilityId || null, key: outcome.key ?? opOf(msg).key ?? null });
    },
  };
}

module.exports = { createFrequencyWire, OP_KINDS, MESSAGE, ACK };
