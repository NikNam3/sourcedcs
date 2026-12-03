'use strict';

// The facility-config getters about Bays (guide §3.5, §4.8.5): a Position's Bays, every Bay of a Facility, and what a
// Bay implies — the Bay-implies-State mapping, the strip type a Bay is reserved for, a Position's Coordination Bay.
// `bayImpliesState` (guide §3.5 rule 4 / §2 "Bay membership expresses operational state") only covers Bays whose name
// cleanly maps to one strip state — Filed, Arrivals and every Coordination Bay imply none. A Position's
// Coordination Bay (`view: 'coordination'`, by convention `<x>-coordination`) is where the cross-Facility coordination primitives (authority/op-kinds.js's
// COORDINATION_OP_KINDS) land a proposed Strip replica (docs/adr/0015).

const { deepClone, configOf } = require('./facility-lookup');
const { isFiledPlans, isCoordination } = require('./bay-kinds');

/**
 * @param {() => Map<string, object>} configs  the live configs, keyed by facilityId
 * @param {(facilityId: string) => object|null} getSingleFrequencyApproach  facility-frequencies.js's, for the SFA Bay
 */
function createBayGetters(configs, getSingleFrequencyApproach) {
  const of = (facilityId) => configOf(configs(), facilityId);

  function getBaysFor(positionId, facilityId) {
    return deepClone(of(facilityId).bays[positionId] || []);
  }

  // Includes each Bay's owning positionId — lost by a plain Object.values() flatten otherwise, and the client needs it
  // to keep Bays "grouped by Position, never merged into one undifferentiated pile" (guide §4.8.5 rule 2). Also stamps
  // facilityId, since a client can be signed on at Positions across Facilities and needs to know which Board a Bay
  // belongs to.
  function getAllBays(facilityId) {
    const out = [];
    const config = of(facilityId);
    for (const [positionId, bays] of Object.entries(config.bays)) {
      for (const bay of bays) {
        const d = { ...deepClone(bay), positionId, facilityId };
        // The SFA Bay carries its pool, so a client draws the frequencies from the Bay it shows (docs/adr/0117).
        // Its Racks are the pool's, so a record beyond the file's numbers is one of its Racks (docs/adr/0171).
        // `poolRackIds` are the file's Racks (the pool's uses), which stay with no record; a client keeps the Bay in step
        // from the frequency rows with it.
        if (bay.view === 'sfa-freqs' && config.singleFrequencyApproach) { d.sfaPool = getSingleFrequencyApproach(facilityId).pool; d.poolRackIds = [...d.rackIds]; d.rackIds = [...d.rackIds, ...d.sfaPool.map(p => p.rackId).filter(r => !d.rackIds.includes(r))]; }
        out.push(d);
      }
    }
    return out;
  }

  /**
   * Is this a Bay this Facility actually has?
   *
   * Nothing checked until a scenario created a Strip in `ctr-overflights` when the Bay is `ctr-overflight`: the Strip
   * was created, took a beacon code, and appeared in no Rack on any Board — invisible and unrecoverable, because every
   * read path goes through a Bay. A typo in a client, or a stale bayId after a config change, produced a ghost.
   */
  function bayExists(bayId, facilityId) {
    return getAllBays(facilityId).some(b => b.bayId === bayId);
  }

  /** One Bay's descriptor (bayId, rackIds, impliesState, and the `view` / `capacity` flags), with its positionId, or null. */
  function getBay(bayId, facilityId) {
    return getAllBays(facilityId).find(b => b.bayId === bayId) || null;
  }

  /** A Bay's configured implied EfspState (guide §3.5 rule 4), or null if the Bay doesn't imply one. */
  function bayImpliesState(bayId, facilityId) {
    const bay = getBay(bayId, facilityId);
    return (bay && bay.impliesState) || null;
  }

  /** The Bay whose configured impliesState matches `state` for a Position, or that Position's first Bay as a defensive fallback (guide §3.5 rule 4 accelerator target). */
  function bayForImpliedState(positionId, state, facilityId) {
    // Never the filed-plan Bay (bay-kinds.js): it shows cards, so a Strip filed there is seen by nobody.
    const bays = getBaysFor(positionId, facilityId).filter(b => !isFiledPlans(b));
    // The fallback never lands on a strip-type Bay (`holdsStripType`, docs/adr/0087): that Bay belongs to one strip type, and a caller
    // that gets it back for another strip type's Strip files the Strip under the wrong strip type.
    return bays.find(b => b.impliesState === state) || bays.find(b => !b.holdsStripType) || null;
  }

  /** The strip type a Bay is reserved for (`holdsStripType`, docs/adr/0087), or null for an ordinary Bay. */
  function bayHoldsStripType(bayId, facilityId) {
    const bay = getBay(bayId, facilityId);
    return (bay && bay.holdsStripType) || null;
  }

  /**
   * The Bay a proposed cross-Facility coordination replica lands in for a Position (WP4A, docs/adr/0015) — the Bay
   * whose view is 'coordination' (bay-kinds.js; at most one per Position, facility-schema-bays.js), used by HANDOFF/POINT_OUT/TRAFFIC/OPERATIONAL_REQUEST/AIT's PROPOSE action. Returns
   * null if the Position has no Coordination Bay configured (board/coordination.js treats that as "this Position
   * cannot receive a coordination proposal at all").
   */
  function coordinationBayFor(positionId, facilityId) {
    const bays = getBaysFor(positionId, facilityId);
    return bays.find(isCoordination) || null;
  }

  return { getBaysFor, getAllBays, bayExists, getBay, bayImpliesState, bayForImpliedState, bayHoldsStripType, coordinationBayFor };
}

module.exports = { createBayGetters };
