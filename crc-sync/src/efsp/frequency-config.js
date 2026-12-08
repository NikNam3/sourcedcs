'use strict';

// Who works which station frequency (docs/adr/0171, docs/wip/DES-SSOT-P05-FREQ.md §5.1). The values are the SOT's
// frequencies.all records, keyed `<owner>/<service>`; a facility file says only who works what:
//  - `frequencyOwners`: the owners whose services this Facility's controllers may add, change and remove. An owner is in
//    one Facility at most; a record whose owner no Facility lists is OTHER (read-only, no Facility).
//  - `positionServices`: `{ <Position>: [<key>, ...] }`, the services a Position works, in display order. Each key's owner
//    is one of the Facility's owners.
//  - `singleFrequencyApproach.pool`: `{ servicePrefix, uses }`. Service `<servicePrefix><n>` is Rack `freq-<n>`; `uses`
//    names what each number is for (docs/adr/0117), and a record whose number is not in `uses` is a SPARE.
// The checks here stop start-up (facility-load.js names the file), and the overlay functions join a file with the last
// answer. Nothing here keeps a value: with no answer a Position has no frequency and a Rack has none.

const fs = require('fs');
const path = require('path');
const { dirs } = require('../state-paths');
const { SFA_USES } = require('../facility/schema-kept');

const OWNER = /^[A-Z0-9-]{2,12}$/;
const KEY = /^([A-Z0-9-]{2,12})\/([A-Z0-9-]{1,12})$/;
const PREFIX = /^([A-Z0-9-]{2,12})\/([A-Z0-9-]{0,11})$/;
const NUMBER = /^[1-9][0-9]*$/;
const COMMENT = '_comment';
const RACK_PREFIX = 'freq-';
const SPARE = 'SPARE';
const SFA_MIN_POOL = 5; // JO 7610.14A para 7-1-5 b: "at least five discrete ultra-high frequency (UHF) frequencies"
const SFA_ROTATION_COUNT = 3; // para 7-1-5 c: "the rotation of three frequencies between himself and the GCA controller"
const POOL_KEYS = Object.freeze([COMMENT, 'servicePrefix', 'uses']);
const STATE_FILE = 'efsp-frequencies.json';

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const entries = (obj) => Object.entries(obj || {}).filter(([k]) => k !== COMMENT);

/** `{ owner, service }` of a key, or null when it is not `<owner>/<service>`. */
function splitKey(key) {
  const m = typeof key === 'string' ? KEY.exec(key) : null;
  return m ? { owner: m[1], service: m[2] } : null;
}

/** The owner a service prefix names (`LTAG/SFA-` is LTAG's), or null. */
function prefixOwner(prefix) {
  const m = typeof prefix === 'string' ? PREFIX.exec(prefix) : null;
  return m ? m[1] : null;
}

/** The Rack number of `key` under `prefix` (`LTAG/SFA-9` is 9), or null. */
function rackNumber(key, prefix) {
  if (typeof key !== 'string' || !key.startsWith(prefix)) return null;
  const n = key.slice(prefix.length);
  return NUMBER.test(n) ? n : null;
}

/** Null when the SFA pool is well formed, else why not. */
function poolProblem(pool, owners) {
  if (!isPlainObject(pool)) return 'singleFrequencyApproach.pool must be { servicePrefix, uses } (docs/adr/0171)';
  const stray = Object.keys(pool).find(k => !POOL_KEYS.includes(k));
  if (stray) return `singleFrequencyApproach.pool: unknown key ${JSON.stringify(stray)}`;
  const owner = prefixOwner(pool.servicePrefix);
  if (!owner) return `singleFrequencyApproach.pool.servicePrefix ${JSON.stringify(pool.servicePrefix)} must be <owner>/<service start>`;
  if (!owners.includes(owner)) return `singleFrequencyApproach.pool.servicePrefix ${pool.servicePrefix}: ${owner} is not one of this Facility's frequencyOwners`;
  if (!isPlainObject(pool.uses)) return 'singleFrequencyApproach.pool.uses must be { <n>: use }';
  const uses = Object.entries(pool.uses);
  for (const [n, use] of uses) {
    if (!NUMBER.test(n)) return `singleFrequencyApproach.pool.uses key ${n} is not a number from 1`;
    if (!SFA_USES.includes(use)) return `singleFrequencyApproach.pool.uses ${n}: use must be one of ${SFA_USES.join(', ')}`;
  }
  if (uses.length < SFA_MIN_POOL) return `singleFrequencyApproach.pool needs at least ${SFA_MIN_POOL} frequencies (JO 7610.14A para 7-1-5 b), has ${uses.length}`;
  const rotating = uses.filter(([, use]) => use === 'ROTATION').length;
  if (rotating !== SFA_ROTATION_COUNT) return `singleFrequencyApproach.pool marks ${rotating} frequencies ROTATION; JO 7610.14A para 7-1-5 c rotates ${SFA_ROTATION_COUNT}`;
  return null;
}

/** The Racks the pool's `uses` name, `freq-<n>` in number order: what the SFA Bay must hold. */
function poolRackIds(pool) {
  return Object.keys((pool && pool.uses) || {}).sort((a, b) => a - b).map(n => `${RACK_PREFIX}${n}`);
}

/** Null when one facility file's frequency keys are well formed (frequencyOwners, positionServices, the SFA pool), else why not. */
function checkFacility(config) {
  if (config.positionFrequencies !== undefined) {
    return 'positionFrequencies is no longer read: a Position\'s frequencies are its positionServices, the values the SOT\'s (docs/adr/0171)';
  }
  const owners = config.frequencyOwners === undefined ? [] : config.frequencyOwners;
  if (!Array.isArray(owners) || owners.some(o => typeof o !== 'string' || !OWNER.test(o)) || new Set(owners).size !== owners.length) {
    return 'frequencyOwners must be a list of unique owners (2 to 12 characters of A-Z, 0-9, -)';
  }
  const services = config.positionServices === undefined ? {} : config.positionServices;
  if (!isPlainObject(services)) return 'positionServices must be { <Position>: [<owner>/<service>, ...] }';
  for (const [positionId, keys] of entries(services)) {
    if (!(config.positions || []).includes(positionId)) return `positionServices names unknown Position ${positionId}`;
    if (!Array.isArray(keys)) return `positionServices.${positionId} must be a list of <owner>/<service> keys`;
    if (new Set(keys).size !== keys.length) return `positionServices.${positionId} names a service twice`;
    for (const key of keys) {
      const k = splitKey(key);
      if (!k) return `positionServices.${positionId}: ${JSON.stringify(key)} is not <owner>/<service>`;
      if (!owners.includes(k.owner)) return `positionServices.${positionId}: ${key} is not one of this Facility's frequencyOwners`;
    }
  }
  if (config.singleFrequencyApproach) {
    const pool = config.singleFrequencyApproach.pool;
    const problem = poolProblem(pool, owners);
    if (problem) return problem;
    // The SFA Bay's Racks are the pool's (docs/adr/0117): one per `uses` number. A record beyond them adds its Rack at run time.
    const racks = poolRackIds(pool);
    const bay = Object.values(config.bays || {}).flat().find(b => b && b.view === 'sfa-freqs');
    const bayRacks = (bay && bay.rackIds) || [];
    if (bayRacks.length !== racks.length || !bayRacks.every(r => racks.includes(r))) {
      return `the SFA Bay's Racks (${bayRacks.join(', ')}) must be exactly the pool's (${racks.join(', ')}), freq-<n> for each uses number`;
    }
  }
  return null;
}

/**
 * Null when no owner is in two Facilities' frequencyOwners, else `{ detail, facilityIds }`.
 * @param {Map<string, object>} configs facilityId -> config
 */
function checkAcross(configs) {
  const ownerOf = new Map();
  for (const [facilityId, config] of configs) {
    for (const owner of config.frequencyOwners || []) {
      if (ownerOf.has(owner)) return { detail: `${owner} is in the frequencyOwners of both ${ownerOf.get(owner)} and ${facilityId}: an owner is in one Facility at most`, facilityIds: [ownerOf.get(owner), facilityId] };
      ownerOf.set(owner, facilityId);
    }
  }
  return null;
}

/** Throws when the old frequency table's state file is still there (strict, docs/adr/0095): the move deletes it first. */
function checkNoStateFile(env) {
  const file = path.join(dirs(env).stateDir, STATE_FILE);
  if (fs.existsSync(file)) {
    throw new Error(`[efsp-facility-config] ${file}: state file ${STATE_FILE} is no longer read: frequencies live in the SOT (docs/adr/0171); delete it after the import`);
  }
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

module.exports = { checkFacility, checkAcross, checkNoStateFile, positionFrequencies, sfaPool, poolRackIds, splitKey, rackNumber, STATE_FILE, RACK_PREFIX, SPARE };
