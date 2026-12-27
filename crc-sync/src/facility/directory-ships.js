'use strict';

// The directory's questions about ships (schema-ships.js), spread into directory.js. Pure; the same rules: unknown -> null
// or [], never a first match, answers are copies. A catapult is `<ship>/CAT<n>` (CVN72/CAT1), as a runway end is `LTAG/05`.
//   shipIds() · shipsOfFacility(facilityId) · shipsOf(pos) (the ships it works) · dcsTypeOf(ship) · deckOf(ship) · catapultsOf(ship) (in
//   number order) · shipAreaOf(ship) (null: she has none) · steeringOf(ship) (schema-ship-steering.js; null: nobody steers her) · tankerOf(ship) (schema-ship-tanker.js; null: she has none) · tankersMax(ship) (how many she has) · shipOf(placeId) (the ship's own id, or her catapult's) · isClearOfLandingArea(catapult) (null: no such one)

const catapultId = (ship, no) => `${ship}/CAT${no}`;

/** @param {object[]} configs the facility files' configs in displayOrder */
function shipQuestions(configs) {
  const ships = new Map();     // ship id -> { facilityId, ship }
  const catapults = new Map(); // catapult id -> { shipId, catapult }
  for (const c of configs) {
    for (const [id, ship] of Object.entries(c.ships ?? {})) {
      ships.set(id, { facilityId: c.facility, ship });
      for (const no of Object.keys(ship.deck.catapults).sort()) catapults.set(catapultId(id, no), { shipId: id, catapult: ship.deck.catapults[no] });
    }
  }
  const idsWhere = (pick) => [...ships].filter(([, entry]) => pick(entry)).map(([id]) => id);

  return {
    shipIds: () => [...ships.keys()],
    shipsOfFacility: (facilityId) => idsWhere(e => e.facilityId === facilityId),
    shipsOf: (pos) => idsWhere(e => e.ship.positions.includes(pos)),
    dcsTypeOf: (id) => ships.get(id)?.ship.dcsType ?? null,
    deckOf: (id) => (ships.has(id) ? structuredClone(ships.get(id).ship.deck) : null),
    shipAreaOf: (id) => structuredClone(ships.get(id)?.ship.area ?? null),
    steeringOf: (id) => structuredClone(ships.get(id)?.ship.steering ?? null),
    tankerOf: (id) => structuredClone(ships.get(id)?.ship.tanker ?? null),
    tankerCallsign: (id, side) => ships.get(id)?.ship.tanker?.aircraft.find(a => a.side === side)?.callsign ?? null,
    tankersMax: (id) => ships.get(id)?.ship.tanker?.aircraft.length ?? 0,
    catapultsOf: (id) => [...catapults].filter(([, e]) => e.shipId === id).map(([cat]) => cat),
    shipOf: (placeId) => (ships.has(placeId) ? placeId : catapults.get(placeId)?.shipId ?? null),
    isClearOfLandingArea: (cat) => catapults.get(cat)?.catapult.clearOfLandingArea ?? null,
  };
}

module.exports = { shipQuestions };
