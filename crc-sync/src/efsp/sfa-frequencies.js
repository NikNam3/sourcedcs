'use strict';

// The single frequency approach rules (docs/wip/DES-SSOT-P05-FREQ.md §5.2a). The SOT checks only the channel rule; these
// need the flights, so crc-sync checks them before it sends a change to an SFA service:
//  - an SFA frequency is UHF, 225 to 399.975 MHz, and unique within the pool (docs/adr/0117, 0131 §4);
//  - a change or removal while a live Strip's flight is on that frequency is FREQUENCY_IN_USE (docs/adr/0131 §5): the
//    Rack is that frequency (sfa.js), and the flight's working frequency stays as cleared;
//  - only a SPARE is removed, so the pool never loses its initial-contact or rotation frequencies;
//  - an SFA ADD takes the next free number above the pool's `uses` (docs/adr/0138 §1's SPARE).
// An admin hand change (sot/tools/send.ts) skips them (accepted cost): watchHandChanges logs one warning naming the Rack
// and the flights, and refuses nothing, because the SOT has already changed. Pure: no SOT call, no store.

const { SFA_MIN_MHZ, SFA_MAX_MHZ } = require('../facility/schema-kept');
const { SFA_USE } = require('./sfa');
const frequencyConfig = require('./frequency-config');

const { no: refuse } = require('./refusals');
const fmt = (mhz) => mhz.toFixed(3);

/** Null when `mhz` may be an SFA frequency (UHF, docs/adr/0117), else the problem. */
function bandProblem(mhz) {
  if (typeof mhz !== 'number' || !Number.isFinite(mhz) || mhz < SFA_MIN_MHZ || mhz > SFA_MAX_MHZ) {
    return `an SFA frequency is UHF, ${SFA_MIN_MHZ} to ${SFA_MAX_MHZ} MHz`;
  }
  return null;
}

/**
 * Null when `op` on the SFA pool may go to the SOT, else the refusal `{ refusal, detail }`. Ops: `SetFrequency { key, mhz }`,
 * `RemoveFrequency { key }` and `AddFrequency { key, mhz }` on an SFA key, `AddFrequency { sfa: true, mhz }`. A Set or
 * Remove on a key with no record is left to the SOT (its NOT_FOUND).
 * @param {object} d
 * @param {string} d.facilityId
 * @param {object} d.op
 * @param {{rackId: string, mhz: number|null, use: string, key: string}[]} d.pool getSingleFrequencyApproach's pool
 * @param {(facilityId: string, mhz: number) => boolean} d.inUse whether a live Strip of the Facility has a flight on `mhz`
 */
function sfaProblem({ facilityId, op, pool, inUse }) {
  const entry = op.sfa === true ? null : pool.find(p => p.key === op.key) || null;
  const current = entry ? entry.mhz : null;
  if (op.kind === 'RemoveFrequency') {
    if (!entry || current === null) return null;
    if (entry.use !== SFA_USE.SPARE) return refuse('VALIDATION_ERROR', `${entry.rackId} is ${entry.use}: only a SPARE is removed; change its frequency instead`);
    if (inUse(facilityId, current)) return refuse('FREQUENCY_IN_USE', `a flight is on ${fmt(current)}: hand it off or move it before removing this SFA frequency`);
    return null;
  }
  const band = bandProblem(op.mhz);
  if (band) return refuse('VALIDATION_ERROR', band);
  if (op.mhz === current) return null;
  const other = pool.find(p => p.key !== op.key && p.mhz === op.mhz);
  if (other) return refuse('VALIDATION_ERROR', `${fmt(op.mhz)} is already the SFA pool's ${other.rackId}`);
  if (op.kind === 'SetFrequency' && current !== null && inUse(facilityId, current)) {
    return refuse('FREQUENCY_IN_USE', `a flight is on ${fmt(current)}: hand it off or move it before changing this SFA frequency`);
  }
  return null;
}

/**
 * The key an SFA ADD puts: `<servicePrefix><n>`, n the lowest number above the highest `uses` number that no Rack of the
 * pool holds a record on.
 * @param {{key: string, mhz: number|null}[]} pool getSingleFrequencyApproach's pool
 * @param {string} servicePrefix
 * @param {object} uses the facility file's pool `uses`
 */
function nextSfaKey(pool, servicePrefix, uses) {
  const taken = new Set(pool.filter(p => p.mhz !== null).map(p => frequencyConfig.rackNumber(p.key, servicePrefix)).filter(Boolean).map(Number));
  let n = Math.max(0, ...Object.keys(uses || {}).map(Number)) + 1;
  while (taken.has(n)) n++;
  return `${servicePrefix}${n}`;
}

/** Whether `key` is a service of the Facility's SFA pool (`<servicePrefix><n>`). */
function isSfaKey(facilityId, key, facilityConfig) {
  if (!facilityConfig.getFacilityIds().includes(facilityId)) return false;
  const sfa = facilityConfig.getFacilityConfig(facilityId).singleFrequencyApproach;
  return !!(sfa && sfa.pool && frequencyConfig.rackNumber(key, sfa.pool.servicePrefix));
}

/**
 * Warns once per SFA Rack whose frequency a flight was on and that an answer changed or took away without a crc-sync
 * op (docs/wip/DES-SSOT-P05-FREQ.md §5.2a). Refuses nothing: the SOT has already changed.
 * @param {object} d
 * @param {{facilityId: string, rackId: string, key: string, mhz: number|null}[]} d.before the SFA Racks before the answer
 * @param {{facilityId: string, rackId: string, key: string, mhz: number|null}[]} d.after the SFA Racks after it
 * @param {(facilityId: string, mhz: number) => string[]} d.flightsOn the flights of the Facility's live Strips on `mhz`
 * @param {{warn: Function}} d.log
 * @param {Set<string>} [d.own] keys whose change was crc-sync's own
 */
function watchHandChanges({ before, after, flightsOn, log, own = new Set() }) {
  const now = new Map(after.map(p => [`${p.facilityId} ${p.key}`, p.mhz]));
  for (const p of before) {
    if (p.mhz === null || own.has(p.key)) continue;
    const mhz = now.has(`${p.facilityId} ${p.key}`) ? now.get(`${p.facilityId} ${p.key}`) : null;
    if (mhz === p.mhz) continue;
    const flights = flightsOn(p.facilityId, p.mhz);
    if (flights.length) log.warn('SFA frequency changed under a flight', { rackId: p.rackId, key: p.key, flights });
  }
}

module.exports = { sfaProblem, nextSfaKey, isSfaKey, watchHandChanges, bandProblem };
