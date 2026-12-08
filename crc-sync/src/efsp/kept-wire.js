'use strict';

// The kept EFSP wire (STATE-MODEL-PLAN-S2 Task 14, P3): the airspace and frequency families through the skeleton
// (wire/skeleton.js), sign-on (positions-wire.js), the stores' resync (docs/adr/0106), the snapshot a session gets at
// connect, the heartbeat's `stores`, and the frequency frames. Every flight message is the flight wire's
// (src/flight-runtime/wire/); nothing here knows a flight.
//
// handleMessage returns `{ ack, broadcasts }` (or `{ ack: null, broadcasts, later }` for a family the SOT answers), or
// null for a message that is not a kept EFSP message: `ack` to the sender, `broadcasts` to every session.

const skeleton = require('./wire/skeleton');
const families = require('./wire/families');
const { VERSION, frequencyDelta } = require('./wire/kept-frames');
const { STORE_SYNC } = require('./stores');
const { allPositions, setPositions, positionsFrames } = require('./positions-wire');
const { wireTopology } = require('./facility-topology');
const { audited } = require('./wire/refusal-audit');

/** The sync-declared stores that exist in this ctx: `{ ...declaration, store }`. */
function syncedStores(ctx) {
  return STORE_SYNC.filter(d => ctx.stores[d.registryKey]).map(d => ({ ...d, store: ctx.stores[d.registryKey] }));
}

/** The heartbeat's `stores`: `{ [snapshotKey]: { seq, epoch } }` (docs/adr/0106), the same for every session. */
function heartbeatStores(ctx) {
  return Object.fromEntries(syncedStores(ctx).map(({ key, store }) => [key, { seq: store.currentSeq, epoch: store.epoch }]));
}

/** An efsp-resync-reply's `stores`: each store the client named whose seq or epoch is not ours, with its slice. */
function storeSlicesFor(ctx, asked) {
  const out = {};
  for (const { key, store } of syncedStores(ctx)) {
    const have = asked[key];
    if (!have || typeof have !== 'object') continue;
    if (have.epoch === store.epoch && have.lastSeq === store.currentSeq) continue;
    out[key] = { seq: store.currentSeq, epoch: store.epoch, slice: families.bySnapshotKey[key].snapshot(ctx) };
  }
  return out;
}

function snapshotMessage(ctx, session = null) {
  const { facility } = ctx;
  const facilityIds = facility.getFacilityIds();
  const storeSeqs = {};
  const storeEpochs = {};
  for (const { key, store } of syncedStores(ctx)) { storeSeqs[key] = store.currentSeq; storeEpochs[key] = store.epoch; }
  const tail = {};
  for (const family of families.FAMILIES) if (family.snapshotKey) tail[family.snapshotKey] = family.snapshot(ctx);
  return {
    version: VERSION, type: 'efsp-snapshot',
    facilities: facilityIds,
    // The client's Facility directory (facility-topology.js): Positions, roles, display order, consolidation.
    facilityTopology: wireTopology(facility, ctx.directory),
    // Whose airspace is outside every jurisdiction area (efsp-airspaces.json): an id, or null for nobody's.
    fallbackFacility: ctx.airspaceStore.fallbackFacilityId,
    storeSeqs, storeEpochs,
    positionLetters: facility.allPositionLetters(),
    airportSurfacePositions: facility.allAirportSurfacePositions(),
    positions: allPositions(ctx),
    ...tail,
    frequencyState: ctx.serviceFrequencies.state(),
    frequencyOwnersByFacility: Object.fromEntries(facilityIds.map(f => [f, [...(facility.getFacilityConfig(f).frequencyOwners || [])]])),
    ...(session ? { self: { controllerId: session.controllerId || null } } : {}),
  };
}

function resync(ctx, msg) {
  if (msg.stores && typeof msg.stores === 'object') {
    return { ack: { version: VERSION, type: 'efsp-resync-reply', answer: 'stores', stores: storeSlicesFor(ctx, msg.stores) }, broadcasts: [] };
  }
  return { ack: { ...snapshotMessage(ctx), type: 'efsp-resync-reply', answer: 'snapshot' }, broadcasts: [] };
}

function handleMessage(ctx, session, msg, persist) {
  const family = families.byType[msg.type];
  if (family) return audited(ctx, session, msg, skeleton.run(family, ctx, session, msg, persist));
  if (msg.type === 'efsp-set-positions') return setPositions(ctx, session, msg);
  if (msg.type === 'efsp-resync') return resync(ctx, msg);
  return null;
}

/** The frequencies as one efsp-frequency-delta per Facility and one for OTHER (facilityId null). */
function frequencyFrames(ctx) {
  return [...ctx.facility.getFacilityIds(), null].map(f => frequencyDelta(ctx.serviceFrequencies, f));
}

/** What a frequencies answer sends (docs/adr/0171): each changed Facility's delta, then every Facility's Positions. */
function frequencyChangeFrames(ctx, facilityIds) {
  const deltas = facilityIds.map(f => frequencyDelta(ctx.serviceFrequencies, f));
  return facilityIds.some(f => f !== null) ? [...deltas, ...positionsFrames(ctx)] : deltas;
}

module.exports = { handleMessage, snapshotMessage, heartbeatStores, frequencyFrames, frequencyChangeFrames };
