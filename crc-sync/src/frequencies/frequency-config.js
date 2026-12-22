'use strict';

// Who works which station frequency (docs/adr/0171, docs/wip/DES-SSOT-P05-FREQ.md §5.1). The values are the SOT's
// frequencies.all records, keyed `<owner>/<service>`; a facility file says only who works what:
//  - `frequencyOwners`: the owners whose services this Facility's controllers may add, change and remove. An owner is in
//    one Facility at most; a record whose owner no Facility lists is OTHER (read-only, no Facility).
//  - `positionServices`: `{ <Position>: [<key>, ...] }`, the services a Position works, in display order. Each key's owner
//    is one of the Facility's owners.
//  - `singleFrequencyApproach.pool`: `{ servicePrefix, uses }`. Service `<servicePrefix><n>` is Rack `freq-<n>`; `uses`
//    names what each number is for (docs/adr/0117), and a record whose number is not in `uses` is a SPARE.
// The start-up checks of these keys are the facility loader's (src/facility/schema-kept.js, src/facility/checks.js); the
// overlay functions here join a file with the last answer. Nothing here keeps a value: with no answer a Position has no
// frequency and a Rack has none.

const KEY = /^([A-Z0-9-]{2,12})\/([A-Z0-9-]{1,12})$/;
const NUMBER = /^[1-9][0-9]*$/;
const COMMENT = '_comment';
const RACK_PREFIX = 'freq-';
const SPARE = 'SPARE';

const entries = (obj) => Object.entries(obj || {}).filter(([k]) => k !== COMMENT);

/** `{ owner, service }` of a key, or null when it is not `<owner>/<service>`. */
function splitKey(key) {
  const m = typeof key === 'string' ? KEY.exec(key) : null;
  return m ? { owner: m[1], service: m[2] } : null;
}

/** The Rack number of `key` under `prefix` (`LTAG/SFA-9` is 9), or null. */
function rackNumber(key, prefix) {
  if (typeof key !== 'string' || !key.startsWith(prefix)) return null;
  const n = key.slice(prefix.length);
  return NUMBER.test(n) ? n : null;
}

/** The Racks the pool's `uses` name, `freq-<n>` in number order: what the SFA Bay must hold. */
function poolRackIds(pool) {
  return Object.keys((pool && pool.uses) || {}).sort((a, b) => a - b).map(n => `${RACK_PREFIX}${n}`);
}

/**
 * A Facility's Position frequencies, `{ <Position>: [{ label: service, mhz }] }`: its positionServices joined with the
 * answer's records. A key with no record is left out, and a Position with none is not listed.
 * @param {object} config the facility file
 * @param {Map<string, {mhz:number}>|null} records the last answer's records by key, null with no answer
 */
function positionFrequencies(config, records) {
  const out = {};
  if (!records) return out;
  for (const [positionId, keys] of entries(config.positionServices)) {
    const list = keys.filter(key => records.has(key)).map(key => ({ label: splitKey(key).service, mhz: records.get(key).mhz }));
    if (list.length) out[positionId] = list;
  }
  return out;
}

/**
 * The SFA pool as Racks, `[{ rackId: 'freq-<n>', mhz, use, key }]` in number order: every `uses` number (`mhz: null`
 * with no record) and every record under the prefix (a number not in `uses` is a SPARE).
 * @param {{servicePrefix:string, uses:object}} pool the facility file's
 * @param {Map<string, {mhz:number}>|null} records
 */
function sfaPool(pool, records) {
  const numbers = new Set(Object.keys(pool.uses));
  for (const key of records ? records.keys() : []) {
    const n = rackNumber(key, pool.servicePrefix);
    if (n) numbers.add(n);
  }
  return [...numbers].sort((a, b) => a - b).map((n) => {
    const key = `${pool.servicePrefix}${n}`;
    const record = records ? records.get(key) : undefined;
    return { rackId: `${RACK_PREFIX}${n}`, mhz: record ? record.mhz : null, use: pool.uses[n] || SPARE, key };
  });
}

module.exports = { positionFrequencies, sfaPool, poolRackIds, splitKey, rackNumber, RACK_PREFIX, SPARE };
