'use strict';

// The station frequencies crc-sync works with are the SOT's frequencies.all (docs/adr/0171, docs/wip/DES-SSOT-P05-FREQ.md
// §5.2): followed with sim/collection-follower.js, each answer is joined with the facility files (the directory's
// frequencyOwnersOf, positionServicesOf, sfaOf) into a Position's frequencies (positionFrequencies), the SFA pool's Racks
// (sfaOf) and the rows the FREQUENCIES panel draws, per Facility. crc-sync keeps
// no frequency of its own: the last answer, in memory, is all there is. With no answer there are no rows, no Position has
// a frequency and the SFA Racks have none; an answer the sot-client marks `old` (the SOT unreachable) still serves its
// values, every row marked OLD.
//
// A row: `{ facilityId, kind: 'SERVICE'|'SFA', key, owner, service, mhz, setAt, setBy, positions, rackId?,
// use?, state: 'OK'|'OLD' }`. A record belongs to the Facility whose frequencyOwners has its owner; one no Facility
// lists is OTHER (`facilityId: null`). Order: Facility file order (OTHER last), then the positionServices order, then by
// key. `positions` are the Positions whose positionServices name the key ([] for a service nobody works, an ATIS one).
// An SFA row is a record under the pool's servicePrefix: its Rack and use (frequency-config.js's sfaPool).
//
// An answer that changes or takes away an SFA frequency a flight is on, without a crc-sync op, is an admin hand change:
// one warning naming the Rack and the flights (sfa-frequencies.js's watchHandChanges, §5.2a). crc-sync's own sends are
// told apart by noteOwnChange(key), called before the send and consumed by the next answer that changes that key
// (dropOwnChange(key) when the send fails). The frequency ops send their change with sendChange (the wire family,
// frequency-wire.js), through the client this follows with.

const { followCollection } = require('../sim/collection-follower');
const frequencyConfig = require('./frequency-config');
const { watchHandChanges } = require('./sfa-frequencies');
const log = require('../log').logger('efsp:service-frequencies');

const DOMAIN = 'frequencies';
const ITEM = 'all';
const byKey = (a, b) => a.localeCompare(b, 'en', { numeric: true });

/** The state an answer gives: OK, OLD (a kept OK the sot-client marked old), or NONE. */
function stateOf(known) {
  if (!known || known.state !== 'OK' || !Array.isArray(known.value)) return 'NONE';
  return known.old ? 'OLD' : 'OK';
}

/** Whether two records say the same (the stored fields the SOT writes). */
const sameRecord = (a, b) => !!a && !!b && a.mhz === b.mhz && a.setAt === b.setAt && a.setBy === b.setBy;

/** The answer's records by key, or null when it has none. */
function recordsOf(known) {
  if (stateOf(known) === 'NONE') return null;
  const out = new Map();
  for (const entry of known.value) if (entry && typeof entry.key === 'string' && entry.record) out.set(entry.key, entry.record);
  return out;
}

/**
 * One Facility's rows (or OTHER's, `facilityId` null) from the records.
 * @param {string|null} facilityId
 * @param {{ positionServices: object, singleFrequencyApproach: object|null }} config its file's frequency keys (none for OTHER)
 * @param {string[]} keys the records' keys that belong here
 */
function buildRows(facilityId, config, keys, records, state) {
  const services = Object.entries(config.positionServices).filter(([positionId]) => positionId !== '_comment');
  const ordered = [];
  for (const [, list] of services) for (const key of list) if (keys.includes(key) && !ordered.includes(key)) ordered.push(key);
  for (const key of [...keys].sort(byKey)) if (!ordered.includes(key)) ordered.push(key);
  const pool = config.singleFrequencyApproach ? config.singleFrequencyApproach.pool : null;
  return ordered.map((key) => {
    const { owner, service } = frequencyConfig.splitKey(key);
    const record = records.get(key);
    const row = { facilityId, kind: 'SERVICE', key, owner, service, mhz: record.mhz, setAt: record.setAt ?? null, setBy: record.setBy ?? null };
    row.positions = services.filter(([, list]) => list.includes(key)).map(([positionId]) => positionId);
    const n = pool ? frequencyConfig.rackNumber(key, pool.servicePrefix) : null;
    if (n) Object.assign(row, { kind: 'SFA', rackId: `${frequencyConfig.RACK_PREFIX}${n}`, use: pool.uses[n] || frequencyConfig.SPARE });
    row.state = state;
    return row;
  });
}

/**
 * @param {object} d
 * @param {{get: Function, subscribe: Function, send: Function}|null} [d.sot] the sot-client (src/sot.js); null follows nothing until start()
 * @param {object} d.directory the facility directory (facility/directory.js): facilityIds, frequencyOwnersOf, positionServicesOf, sfaOf
 * @param {(facilityIds: (string|null)[]) => void} [d.onChange] the Facilities (null: OTHER) whose rows or state an answer changed
 * @param {(facilityId: string, mhz: number) => boolean} [d.inUse] whether a live Strip of the Facility has a flight on `mhz`
 *   (the SFA rules, docs/wip/DES-SSOT-P05-FREQ.md §5.2a), handed on as `inUse`
 * @param {(facilityId: string, mhz: number) => string[]} [d.flightsOn] those flights (callsign, else flight data id), for
 *   the hand-change warning
 * @returns {{ start: (sot: object|null) => void, noteAnswer: (known: object|null) => void, rowsFor: (facilityId: string|null) => object[],
 *   getAll: () => object[], state: () => 'OK'|'OLD'|'NONE', recordOf: (key: string) => object|null, inUse: Function,
 *   positionFrequencies: (facilityId: string) => object, sfaOf: (facilityId: string) => object|null,
 *   sendChange: (body: object, actor: object) => Promise<object>, noteOwnChange: (key: string) => void,
 *   dropOwnChange: (key: string) => void, watch: (fn: () => void) => () => void, stop: () => void }}
 *   `watch(fn)` calls fn after every answer (and returns the unwatch): a reader of its own records compares them itself.
 */
function createServiceFrequencies({ sot = null, directory, onChange = () => {}, inUse = () => false, flightsOn = () => [] } = {}) {
  let follower = null;
  let client = null;
  let state = 'NONE';
  let records = null;
  let rows = new Map(); // facilityId (null: OTHER) -> rows
  let said = new Map(); // facilityId -> what its delta said last (state and rows)
  const ownPending = new Set(); // keys crc-sync has sent a change to, until an answer changes them
  const watchers = new Set(); // other readers told of every answer (atis-frequencies.js)

  const groups = () => [...directory.facilityIds(), null];
  const fileOf = (facilityId) => (facilityId === null ? { positionServices: {}, singleFrequencyApproach: null }
    : { positionServices: directory.positionServicesOf(facilityId), singleFrequencyApproach: directory.sfaOf(facilityId) });

  /**
   * A Facility's Position frequencies, `{ <Position>: [ { label: service, mhz } ] }`: its positionServices joined with
   * the answer; `{}` with none (frequency-config.js).
   */
  const positionFrequencies = (facilityId) => frequencyConfig.positionFrequencies(fileOf(facilityId), records);

  /**
   * A Facility's single frequency approach (docs/adr/0117), its pool as Racks `[{ rackId: 'freq-<n>', mhz, use, key }]`
   * from the answer (frequency-config.js's sfaPool: `mhz: null` for a number with no record), or null when it has none.
   */
  function sfaOf(facilityId) {
    const sfa = directory.sfaOf(facilityId);
    return sfa ? { ...sfa, pool: frequencyConfig.sfaPool(sfa.pool, records) } : null;
  }

  /** Every Facility's SFA Racks as the answer gives them now, `{ facilityId, rackId, key, mhz }`. */
  const sfaRacks = () => directory.facilityIds().flatMap((facilityId) => {
    const sfa = sfaOf(facilityId);
    return sfa ? sfa.pool.map(p => ({ facilityId, rackId: p.rackId, key: p.key, mhz: p.mhz })) : [];
  });

  /** The keys whose record differs between two answers' records, the pending own ones among them consumed. */
  function consumeOwn(before, after) {
    const own = new Set();
    for (const key of new Set([...before.keys(), ...after.keys()])) {
      if (sameRecord(before.get(key), after.get(key)) || !ownPending.has(key)) continue;
      ownPending.delete(key);
      own.add(key);
    }
    return own;
  }

  /** One answer: the records, the rows, and onChange with every group whose delta would now say something else. */
  function noteAnswer(known) {
    const prevRecords = records;
    const prevRacks = prevRecords ? sfaRacks() : null;
    state = stateOf(known);
    records = recordsOf(known);
    // No answer is no hand change (the SOT unreachable), and the first answer changes nothing.
    if (prevRecords && records) {
      watchHandChanges({ before: prevRacks, after: sfaRacks(), flightsOn, log, own: consumeOwn(prevRecords, records) });
    }
    const ownerOf = new Map();
    for (const facilityId of directory.facilityIds()) {
      for (const owner of directory.frequencyOwnersOf(facilityId)) ownerOf.set(owner, facilityId);
    }
    const keysOf = new Map(groups().map(id => [id, []]));
    for (const key of records ? records.keys() : []) {
      const split = frequencyConfig.splitKey(key);
      if (!split) continue; // the SOT checks keys; one it let through that is not <owner>/<service> has nowhere to go
      keysOf.get(ownerOf.has(split.owner) ? ownerOf.get(split.owner) : null).push(key);
    }
    const next = new Map();
    const nextSaid = new Map();
    const changed = [];
    for (const id of groups()) {
      const list = records ? buildRows(id, fileOf(id), keysOf.get(id), records, state) : [];
      next.set(id, list);
      const now = JSON.stringify([state, list]);
      nextSaid.set(id, now);
      if (said.get(id) !== now && !(said.get(id) === undefined && state === 'NONE')) changed.push(id);
    }
    rows = next;
    said = nextSaid;
    if (changed.length) onChange(changed);
    for (const fn of watchers) {
      try { fn(); } catch (err) { log.error('frequency watcher failed', { error: err && err.message }); }
    }
  }

  function start(sotClient) {
    stop();
    client = sotClient || null;
    follower = followCollection({ sot: client, domain: DOMAIN, item: ITEM, onAnswer: noteAnswer });
  }

  function stop() {
    if (follower) follower.stop();
    follower = null;
    client = null;
  }

  /** One change to frequencies.all (the sot-client's send answer); with no client, the answer of an unreachable SOT. */
  function sendChange(body, actor) {
    if (!client) return Promise.resolve({ ok: false, status: 0, error: 'no SOT client' });
    return client.send(DOMAIN, ITEM, body, actor);
  }

  if (sot) start(sot);

  return {
    start,
    stop,
    noteAnswer,
    rowsFor: (facilityId) => (rows.get(facilityId === undefined ? null : facilityId) || []).map(r => ({ ...r, positions: [...r.positions] })),
    getAll: () => groups().flatMap(id => (rows.get(id) || []).map(r => ({ ...r, positions: [...r.positions] }))),
    state: () => state,
    recordOf: (key) => (records && records.has(key) ? { ...records.get(key) } : null),
    inUse,
    positionFrequencies,
    sfaOf,
    sendChange,
    noteOwnChange: (key) => { ownPending.add(key); },
    watch: (fn) => { watchers.add(fn); return () => watchers.delete(fn); },
    dropOwnChange: (key) => { ownPending.delete(key); },
  };
}

module.exports = { createServiceFrequencies };
