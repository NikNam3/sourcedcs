'use strict';

// The Center takes an empty approach's airspace (H284; DES-OPENAIP §5; 7110.65 4-3-4, a Center gives the releases where
// no approach control works). An approach Position (role AP) that nobody holds (staffing.js staffed: signed on or
// covered by its Facility's consolidation, which ends at AP) is covered by the owners of every jurisdiction area that cuts
// one of its areas out (`excludes`: LTAA-E excludes ADANA-MTMA; the airspace reader's ownersAround), in another
// Facility: a Center. Never the tower's, Ground's or Delivery's work (H284): only role AP is covered, and only by the
// areas around its own.
//
// While covered, the Center works the approach's routes (lookups.js routes): a transfer to the approach is also one to
// the Center, a transfer from it also one from the Center, with the same terms (flow, controlAt, frequency, release);
// the approach's release is the Center's (releaseOwner, when one Center covers it; two would be a first match, DES §2);
// and the approach's airspace counts as the Center's (inAirspace). Read from the facility files and the SOT's areas, so
// nothing here names a Position.

const { ROLES } = require('../efsp/authority/roles.js');

/**
 * @param {{ directory, airspaces: { ownersAround(pos): string[] }, staffed: (pos: string) => boolean }} deps
 * @returns {{ coverOf(pos): string[], centersOf(pos): string[], covered(): Array<{ approach: string, centers: string[] }> }}
 */
function createApproachCover({ directory, airspaces, staffed }) {
  if (!directory || !airspaces || typeof staffed !== 'function') throw new Error('createApproachCover: needs directory, airspaces, staffed');

  /** The Centers that take `pos`'s airspace while it is empty, held or not: [] unless it is an approach (ADR 0191 §2, §5). */
  function centersOf(pos) {
    if (directory.roleOf(pos) !== ROLES.AP) return [];
    const home = directory.facilityOf(pos);
    return airspaces.ownersAround(pos).filter(p => directory.facilityOf(p) !== null && directory.facilityOf(p) !== home);
  }

  /** The Centers covering `pos` now: [] unless it is an empty approach with an area some other Facility's area cuts out. */
  const coverOf = (pos) => (staffed(pos) ? [] : centersOf(pos));

  /** Every empty approach that is covered, with its Centers. */
  function covered() {
    return directory.positionsWithRole(ROLES.AP).map(approach => ({ approach, centers: coverOf(approach) })).filter(c => c.centers.length > 0);
  }

  return { coverOf, centersOf, covered };
}

/**
 * The transfers of `from` with the covered approaches' added (see the head): `transfersFrom` the directory's.
 * @returns {object[]}
 */
function withCover(from, transfersFrom, cover) {
  const mine = transfersFrom(from);
  const asCenter = cover.covered().filter(c => c.centers.includes(from)).flatMap(c => transfersFrom(c.approach).map(r => ({ ...r, from })));
  const toCenter = mine.flatMap(r => cover.coverOf(r.to).map(to => ({ ...r, to })));
  return [...mine, ...toCenter, ...asCenter];
}

module.exports = { createApproachCover, withCover };
