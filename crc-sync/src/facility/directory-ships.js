'use strict';

// The directory's questions about ships (schema-ships.js), spread into directory.js. Pure; the same rules: unknown -> null
// or [], never a first match, answers are copies. A catapult is `<ship>/CAT<n>` (CVN72/CAT1), as a runway end is `LTAG/05`.
//   deckPlanOf(ship) { orders, name, plan, airWing } (schema-ship-deck.js; null: nobody works her deck), read again and again and no copy
//   codeOfSide(ship, side)   the squawk of that side number, or null · fixedCodes()   all of them, of every ship (docs/adr/0231)
//   shipIds() · shipsOfFacility(facilityId) · shipsOf(pos) (the ships it works) · dcsTypeOf(ship) · deckOf(ship) · catapultsOf(ship) (in
//   number order) · shipAreaOf(ship) (null: she has none) · steeringOf(ship) (schema-ship-steering.js; null: nobody steers her) · tankerOf(ship) (schema-ship-tanker.js; null: she has none) · tankersMax(ship) (how many she has) · rescueOf(ship) (schema-ship-rescue.js; null: she has none) · shipOf(placeId) (the ship's own id, or her catapult's) · isClearOfLandingArea(catapult) (null: no such one)

const PLANS = require('../flight/ship/deck/plans/index.js');

const catapultId = (ship, no) => `${ship}/CAT${no}`;

/** @param {object[]} configs the facility files' configs in displayOrder */
function shipQuestions(configs) {
  const ships = new Map();     // ship id -> { facilityId, ship }
  const deckPlans = new Map(); // ship id -> { orders, plan, airWing }, the plan itself
  const catapults = new Map(); // catapult id -> { shipId, catapult }
  for (const c of configs) {
    for (const [id, ship] of Object.entries(c.ships ?? {})) {
      ships.set(id, { facilityId: c.facility, ship });
      if (ship.deckPlan) deckPlans.set(id, Object.freeze({ ...ship.deckPlan, name: ship.deckPlan.plan, plan: PLANS[ship.deckPlan.plan] }));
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
    deckPlanOf: (id) => deckPlans.get(id) ?? null,
    codeOfSide: (id, side) => ships.get(id)?.ship.deckPlan?.airWing.find(j => j.side === side)?.code ?? null,
    fixedCodes: () => [...ships.values()].flatMap(({ ship }) => ship.deckPlan?.airWing ?? []).flatMap(j => (j.code ? [j.code] : [])),
    tankerOf: (id) => structuredClone(ships.get(id)?.ship.tanker ?? null),
    tankerCallsign: (id, side) => ships.get(id)?.ship.tanker?.aircraft.find(a => a.side === side)?.callsign ?? null,
    rescueOf: (id) => structuredClone(ships.get(id)?.ship.rescueHelicopter ?? null),
    tankersMax: (id) => ships.get(id)?.ship.tanker?.aircraft.length ?? 0,
    catapultsOf: (id) => [...catapults].filter(([, e]) => e.shipId === id).map(([cat]) => cat),
    shipOf: (placeId) => (ships.has(placeId) ? placeId : catapults.get(placeId)?.shipId ?? null),
    isClearOfLandingArea: (cat) => catapults.get(cat)?.catapult.clearOfLandingArea ?? null,
  };
}

module.exports = { shipQuestions };
