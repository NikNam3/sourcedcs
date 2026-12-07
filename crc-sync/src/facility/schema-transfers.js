'use strict';

// A facility file's routes (STATE-MODEL-PLAN-S2 S1, S2, Task 3; DES-STATE-MODEL §6.4; questions.md Q19, Q20): the
// `transfers` inside the Facility and the `outbound` / `inbound` halves a route between Facilities is made of. Pure;
// schema.js calls it.
//
//   transfers: [ { from, to | outside, flow, controlAt?, frequency?, release?, when?, separation? } ]
//     from        a Position of this file;  to  a Position of this file;  outside  an agency no CRC screen staffs (H212)
//     flow        outbound | inbound | transit (the section the route serves, DES §6.1)
//     controlAt   a control trigger (control-triggers.js; absent: control moves at the accept); an outside route never
//                 takes IN_AIRSPACE (the agency has no area in CRC: the trigger could never be met)
//     frequency   contact | monitor | stays          when  a route-pick WHEN (code, DES §6.4)
//     release     true on the outbound route from a field's runway owner whose receiver owns the release (DES §6.2,
//                 H219); at most one per runway owner (Q19), so releaseOwner(end) is never a first match
//     separation  receiver: the tower takes radar separation with control (the LOA exception of 5-9-5)
//   Two routes between the same Positions need a typed word that tells them apart (route-pick's CHOOSE words: the
//   `when` word, else the receiver): one route per (from, receiver, when).
//   outbound: { <Position>: { released, frequency } }   the sender's half between Facilities (S2; 2-1-15 c)
//   inbound:  { <Position>: { controlAt } }             the receiver's half (S2; Task 7 offers only Positions with one, Q30)

const { WHENS } = require('../flight/route-pick.js');
const { triggerProblem } = require('../flight/control-triggers.js');

const ROUTE_KEYS = Object.freeze(['from', 'to', 'outside', 'flow', 'controlAt', 'frequency', 'release', 'when', 'separation']);
const FLOWS = Object.freeze(['outbound', 'inbound', 'transit']);
const FREQUENCIES = Object.freeze(['contact', 'monitor', 'stays']);
const OUTBOUND_KEYS = Object.freeze(['released', 'frequency']);
const INBOUND_KEYS = Object.freeze(['controlAt']);
const AGENCY = /^[A-Z][A-Z0-9_]*$/;
const OUTSIDE_NEVER = 'IN_AIRSPACE';

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const oneOf = (at, v, list) => (list.includes(v) ? null : `${at}: ${JSON.stringify(v)} is not one of ${list.join(', ')}`);

function checkEnds(at, r, positions) {
  if (!positions.includes(r.from)) return `${at}.from: ${r.from} is not a Position of this Facility`;
  if (own(r, 'to') === own(r, 'outside')) return `${at}: names a receiver Position (to) or an outside agency (outside), one of them`;
  if (own(r, 'to')) {
    if (!positions.includes(r.to)) return `${at}.to: ${r.to} is not a Position of this Facility`;
    if (r.to === r.from) return `${at}.to: a route from ${r.from} to itself`;
  } else if (typeof r.outside !== 'string' || !AGENCY.test(r.outside)) {
    return `${at}.outside: ${JSON.stringify(r.outside)} is not an agency name (upper-case letters, digits, _)`;
  }
  return null;
}

function checkTerms(at, r) {
  const flow = oneOf(`${at}.flow`, r.flow, FLOWS);
  if (flow) return flow;
  if (own(r, 'controlAt')) {
    const problem = triggerProblem(r.controlAt);
    if (problem) return `${at}.controlAt: ${problem}`;
    if (own(r, 'outside') && r.controlAt === OUTSIDE_NEVER) return `${at}.controlAt: ${OUTSIDE_NEVER} cannot be met for an outside agency`;
  }
  if (own(r, 'frequency')) { const p = oneOf(`${at}.frequency`, r.frequency, FREQUENCIES); if (p) return p; }
  if (own(r, 'when')) { const p = oneOf(`${at}.when`, r.when, WHENS); if (p) return p; }
  if (own(r, 'separation') && r.separation !== 'receiver') return `${at}.separation: must be receiver`;
  if (own(r, 'release') && typeof r.release !== 'boolean') return `${at}.release: must be true or false`;
  return null;
}

function checkRelease(at, r, runwayOwners, releaseAt) {
  if (r.release !== true) return null;
  if (!runwayOwners.includes(r.from)) return `${at}.release: ${r.from} is not a field's runway owner (DES §6.2: the departures' receiver owns the release)`;
  if (!own(r, 'to')) return `${at}.release: the release owner is a Position (to), not an outside agency`;
  if (r.flow !== 'outbound') return `${at}.release: only an outbound route carries the release`;
  if (releaseAt.has(r.from)) return `${at}.release: ${r.from} already names its release owner in ${releaseAt.get(r.from)} (one per runway owner, Q19)`;
  releaseAt.set(r.from, at);
  return null;
}

/**
 * @param {object} c  a facility file whose required keys have their types and whose positions and fields are checked
 * @param {{ runwayOwners: string[] }} fields  every towered field's runway owner (schema-fields.js)
 * @returns {string|null}
 */
function checkTransfers(c, { runwayOwners }) {
  const seen = new Map();
  const releaseAt = new Map();
  for (const [i, r] of c.transfers.entries()) {
    const at = `transfers[${i}]`;
    if (!isPlainObject(r)) return `${at}: must be { from, to | outside, flow, ... }`;
    const stray = Object.keys(r).find(k => !ROUTE_KEYS.includes(k));
    if (stray) return `${at}: unknown key ${stray}`;
    const problem = checkEnds(at, r, c.positions) || checkTerms(at, r) || checkRelease(at, r, runwayOwners, releaseAt);
    if (problem) return problem;
    const receiver = own(r, 'to') ? r.to : r.outside;
    const key = JSON.stringify([r.from, receiver, r.when ?? null]);
    if (seen.has(key)) return `${at}: ${r.from} to ${receiver} again, and no typed word tells it from ${seen.get(key)} (route-pick CHOOSE)`;
    seen.set(key, at);
  }
  return null;
}

function checkHalf(key, c, keys, checkOne) {
  for (const [positionId, half] of Object.entries(c[key])) {
    if (!c.positions.includes(positionId)) return `${key}: names unknown Position ${positionId}`;
    const at = `${key}.${positionId}`;
    if (!isPlainObject(half)) return `${at}: must be { ${keys.join(', ')} }`;
    const stray = Object.keys(half).find(k => !keys.includes(k));
    if (stray) return `${at}: unknown key ${stray}`;
    const problem = checkOne(at, half);
    if (problem) return problem;
  }
  return null;
}

/** @returns {string|null} the first problem of `outbound` or `inbound`, or null */
function checkHalves(c) {
  return checkHalf('outbound', c, OUTBOUND_KEYS, (at, h) => (typeof h.released !== 'boolean'
    ? `${at}.released: must be true or false` : oneOf(`${at}.frequency`, h.frequency, FREQUENCIES)))
    || checkHalf('inbound', c, INBOUND_KEYS, (at, h) => {
      if (!own(h, 'controlAt')) return `${at}.controlAt: missing`;
      const problem = triggerProblem(h.controlAt);
      return problem ? `${at}.controlAt: ${problem}` : null;
    });
}

module.exports = { FLOWS, FREQUENCIES, checkTransfers, checkHalves };
