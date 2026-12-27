'use strict';

// A ship as she is this second, for the panels of her Positions (docs/adr/0226): what DCS shows of her (index.js), nothing of it stored
// and nothing decided. What is on the records (windows, Case, catapults, her aircraft) and her planned way go with her place on the flight wire.
//   pictureOf(ship) -> { id, at, motion, wind, overDeck, ordered, windows, intoWind, maxCrossKt, deckDeg, sunsetAt, weather, formation, escorts, jets, cameBack, marshalDme, proposed }
//     at        { lat, lon, headingDeg, courseDeg, kt, magneticDeg } or null: she is not seen
//     motion    { state, isWindAlarm } or null
//     wind      { fromDeg, kt, gustKt } at her deck, true
//     overDeck  { fromDeg, kt, alongKt, acrossKt, isRight }   fromDeg from her bow, clockwise; along and across her landing area, across above 0 from the
//               right; isRight: jets have the wind they need
//     ordered   { courseDeg, kt, overDeck }   what she is steered to now, by hand or by the planner, and the wind that brings
//     windows   window id -> overDeck on the course planned for it
//     intoWind  { courseDeg, kt }   the best course and speed for flying
//     deckDeg   how far her landing area points left of her bow
//     sunsetAt  the next sunset where she is, to the minute
//     weather   { altimeterInHg, visibilitySm, isLess, ceilingFt }
//     formation { axisDeg, fairwayNm, fairwayHalfNm }   the course it is laid out on; jets land and leave along two paths so long and so wide to each
//               side, which escorts keep clear of: ahead on that course, and astern on the final
//     escorts   [{ id, name, type, at: { lat, lon, headingDeg, kt, bearingDeg, nm }|null, state, minutes, isInWay, station: { bearingDeg, nm, isInWay }|null }]
//               seen from her, true; `isInWay`: on one of those paths, of the plane guard never
//     jets      [{ id, phase, rangeNm, bearingDeg, behindNm, acrossM, altFt, climbFpm, relKt, headingDeg }]   by ship aircraft, bearing from her, true;
//               those with a record at her only, and none that stands on deck. headingDeg is its course over the ground
//     cameBack  came-back.js's lines
//     marshalDme  { aircraft id: NM }   how far out it is to hold
//     proposed  { approachAt: { aircraft id: ms }, level: { aircraft id: FL } }   flight/ship/proposals.js
// Unknown is null everywhere. Numbers are rounded to what a panel can show, so a ship that lies still sends the same again.

const { shipAircraftOf } = require('../../flight/ship-aircraft/reads.js');
const { deckWind, isWindRight, coursesIntoWind } = require('../../ship/wind-course.js');
const { approachTimes, marshalDmes, popeyeLevels } = require('../../flight/ship/proposals.js');
const { sunAfter } = require('../../flight/sun.js');
const { isInFairway } = require('../../ship/fairway.js');
const { SHIP } = require('../../ship/tuning.js');

const FT_PER_M = 3.28084;
const MINUTE_MS = 60_000;

const TENTH = 1;
const round = (v, digits = 0) => (Number.isFinite(v) ? Number(v.toFixed(digits)) : null);
const compassDeg = (v, digits = TENTH) => (Number.isFinite(v) ? round((v % 360 + 360) % 360, digits) % 360 : null);

function weatherOf(observation) {
  if (!observation) return null;
  const { visibility, sky, altimeterInHg } = observation;
  return { altimeterInHg: round(altimeterInHg, 2), visibilitySm: visibility?.sm ?? null, isLess: visibility?.less ?? false, ceilingFt: sky?.ceilingFt ?? null };
}

/**
 * @param {object} d
 * @param {object} d.ships index.js @param {{ world() }} d.store @param {{ deckOf(ship) }} d.directory
 * @param {(trueDeg, lat, lon) => number|null} d.toMagnetic
 * @param {() => object|null} d.windNow the wind at a deck (ship/measured/deck-air.js)
 * @param {(ship) => { courseDeg, kt }|null} d.orderedNow @param {(ship) => object} d.windowsNow @param {(ship) => object} d.layoutNow steering/index.js
 * @param {(ship) => object[]} d.cameBackTo came-back.js
 * @param {{ now() }} d.clock mission time
 */
function createShipPicture({ ships, store, directory, toMagnetic, windNow, orderedNow, windowsNow, layoutNow, cameBackTo, clock }) {
  const placeOf = ({ lat, lon, headingDeg, kt }) => ({ lat: round(lat, 5), lon: round(lon, 5), headingDeg: compassDeg(headingDeg), kt: round(kt, TENTH) });

  function jetsOf(ship, her) {
    const ids = new Map(shipAircraftOf(store.world(), ship).filter(a => a.unit !== null).map(a => [a.unit, a.id]));
    return ships.jetsOf(ship).filter(j => ids.has(j.unit) && j.phase !== 'DECK').map(({ unit, phase, place, courseDeg }) => ({
      id: ids.get(unit), phase, rangeNm: round(place.rangeNm, 2), bearingDeg: compassDeg(her.headingDeg + Math.atan2(place.rightM, place.aheadM) * 180 / Math.PI),
      behindNm: round(place.behindNm, 3), acrossM: round(place.acrossM), altFt: round(place.altM * FT_PER_M), climbFpm: round(place.climbMs * FT_PER_M * 60),
      relKt: round(place.relKt), headingDeg: compassDeg(courseDeg) }));
  }

  function overDeckOf(ship, pose, wind) {
    const over = pose && deckWind(pose, wind, directory.deckOf(ship).landingAreaDeg);
    return over && { fromDeg: compassDeg(over.relDeg, 0), kt: round(over.kt), alongKt: round(over.alongKt), acrossKt: round(over.crossKt), isRight: isWindRight(over, minWindOf(ship)) };
  }
  function escortsOf(ship, her, { axisDeg, stations }) {
    const { guard } = store.world().places[ship].facts.shipOrder.values;
    const guide = her && axisDeg !== null && { lat: her.lat, lon: her.lon, courseDeg: axisDeg };
    return ships.escortsOf(ship).map(({ id, name, type, at, relativeDeg, nm, state, minutes }) => {
      const station = stations[id] ?? null;
      return { id, name, type, at: at && her && { ...placeOf(at), bearingDeg: compassDeg(her.headingDeg + relativeDeg), nm: round(nm, 2) }, state, minutes: round(minutes),
        isInWay: Boolean(at && guide) && id !== guard && isInFairway(guide, directory.deckOf(ship).landingAreaDeg, at),
        station: station && { bearingDeg: compassDeg(station.bearingDeg), nm: station.nm, isInWay: station.isInWay } };
    });
  }

  function sunsetFor(her) {
    const { setMs } = her ? sunAfter(her.lat, her.lon, clock.now()) : { setMs: null };
    return setMs === null ? null : Math.round(setMs / MINUTE_MS) * MINUTE_MS;
  }
  const minWindOf = (ship) => store.world().places[ship].facts.landingArea.values.minWindKt;

  function orderedOf(ship, wind) {
    const order = orderedNow(ship);
    return order && { courseDeg: compassDeg(order.courseDeg, 0), kt: round(order.kt), overDeck: overDeckOf(ship, order, wind) };
  }

  function intoWindOf(ship, wind) {
    const best = coursesIntoWind(wind, { deckDeg: directory.deckOf(ship).landingAreaDeg, minWindKt: minWindOf(ship) })?.[0];
    return best ? { courseDeg: compassDeg(best.courseDeg, 0), kt: round(best.kt) } : null;
  }

  return {
    pictureOf(ship) {
      const [her, motion, wind, formation] = [ships.positionOf(ship), ships.motionOf(ship), windNow(), layoutNow(ship)];
      return {
        id: ship,
        at: her && { ...placeOf(her), courseDeg: compassDeg(her.courseDeg), magneticDeg: compassDeg(toMagnetic(her.headingDeg, her.lat, her.lon)) },
        motion: motion && { state: motion.state, isWindAlarm: motion.isWindAlarm ?? false },
        wind: wind && { fromDeg: compassDeg(wind.fromDeg, 0), kt: round(wind.kt), gustKt: round(wind.gustKt) },
        overDeck: overDeckOf(ship, her, wind), ordered: orderedOf(ship, wind), intoWind: intoWindOf(ship, wind),
        windows: Object.fromEntries(Object.entries(windowsNow(ship)).map(([id, pose]) => [id, overDeckOf(ship, pose, wind)])), maxCrossKt: SHIP.maxCrossKt,
        deckDeg: directory.deckOf(ship).landingAreaDeg, sunsetAt: sunsetFor(her),
        weather: weatherOf(ships.observationOf(ship)),
        formation: { axisDeg: compassDeg(formation.axisDeg, 0), fairwayNm: SHIP.fairwayNm, fairwayHalfNm: SHIP.fairwayHalfNm }, escorts: escortsOf(ship, her, formation),
        jets: her ? jetsOf(ship, her) : [],
        cameBack: cameBackTo(ship),
        marshalDme: marshalDmes(store.world(), ship),
        proposed: { approachAt: approachTimes(store.world(), ship, clock.now()), level: popeyeLevels(store.world(), ship) },
      };
    },
  };
}

module.exports = { createShipPicture };
