'use strict';

// The efsp-snapshot's `facilityTopology` (DES-ROLES §4.7, ruling 2a), built from the facility directory of ADR 0177
// (STATE-MODEL-PLAN-S2 Task 14 fix: sign-on stays in stage 2, so the client keeps its directory). One entry per Facility
// in display order:
//   { facilityId, displayOrder, positions: [{ positionId, role, receives, sections, mayCreate, mayFile, startsAirborne, maps, panels }],
//     airports, ships, consolidation, combinesWith?, decks? }
// `airports` are the fields its Positions work, `{ field, positions }` (the sign-on map's marks); `ships` are the ships they work, `{ ship, at,
// positions }`, `at` the middle of the sea she sails in, or null: a mark for the sign-on map, not where she is.
// `combinesWith` is there only where the file has it: such a Facility's Positions are combined as neighbours (schema-combines.js).
// `sections` are the names of the Position's strip sections in the file's order (an empty one is still drawn); `mayCreate`
// the file's `create` list (H281); `mayFile` its `file` list (DES-STEREO §5: the FILE button); `startsAirborne` where a strip made by hand starts: in the air at a Position that lists
// transits, owns a runway or works no field (a ship's), else on the ground (STATE-MODEL-PLAN-S3 Task 4).
// `decks` where a ship's flight deck is worked, by the ship: `{ name, spots, places, keep, zones }` (flight/ship/deck/plans/).
// `maps` are the maps the Position works on, the first the one that opens; `panels` the panels that open instead (position-maps.js).
// Of the old entry's keys the new format no longer has: `receives` (a Position's Strip types a HANDOFF may deliver: there is
// no Strip and no Bay, ADR 0177; sent as [] so the client offers no Strip HANDOFF and warns nothing), `departureHandoff`,
// `arrivalFrom` and `tofiPartners` (replaced by `transfers`, `outbound` and `inbound`, which the flight wire answers),
// `receivers` and `approachButtons` (the carrier's, H204). They are left out; the client reads only the Positions and
// their roles.

const { mapsAt, panelsAt } = require('./position-maps');

const nameOf = (entry) => (typeof entry === 'string' ? entry : Object.keys(entry)[0]);

const zonesOf = (areas) => Object.fromEntries(Object.entries(areas).map(([setFor, all]) => [setFor, all.filter(a => a.kind !== 'CLEAR').map(a => a.outline)]));
const deckOf = ({ name, plan: { spots, places, keep, areas } }) => ({ name, spots, places, keep, zones: zonesOf(areas) });

/** What the strip client needs to know of a Position (see the head). */
function stripsAt(positionId, directory) {
  const sections = directory.sectionsOf(positionId).map(nameOf);
  const fields = directory.fieldsOf(positionId), isInTheAir = fields.length === 0 || fields.some(f => directory.runwayOwner(f) === positionId);
  return { sections, mayCreate: directory.mayCreate(positionId), mayFile: directory.mayFile(positionId), startsAirborne: sections.includes('transit') || isInTheAir, maps: mapsAt(positionId, directory), panels: panelsAt(positionId, directory) };
}

/**
 * @param {object} directory the facility directory (facility/directory.js)
 * @returns {object[]}
 */
function wireTopology(directory) {
  return directory.facilityIds().map((facilityId) => {
    const positions = directory.positionsOf(facilityId);
    const combinesWith = directory.combinesWith(facilityId), decks = directory.shipsOfFacility(facilityId).filter(directory.deckPlanOf).map(ship => [ship, deckOf(directory.deckPlanOf(ship))]);
    return {
      facilityId,
      displayOrder: directory.kept(facilityId).displayOrder,
      positions: positions.map(positionId => ({ positionId, role: directory.roleOf(positionId), receives: [], ...stripsAt(positionId, directory) })),
      airports: directory.fieldsOfFacility(facilityId).map(field => ({ field, positions: positions.filter(p => directory.fieldsOf(p).includes(field)) })).filter(a => a.positions.length),
      ships: directory.shipsOfFacility(facilityId).map(ship => ({ ship, at: directory.steeringOf(ship)?.middle ?? null, positions: positions.filter(p => directory.shipsOf(p).includes(ship)) })),
      consolidation: Object.fromEntries(positions.map(p => [p, directory.consolidationOf(p)]).filter(([, list]) => list.length)),
      ...(combinesWith && { combinesWith }),
      ...(decks.length && { decks: Object.fromEntries(decks) }),
    };
  });
}

module.exports = { wireTopology };
