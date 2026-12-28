'use strict';

// Where an aircraft is, seen from the ship: metres ahead and right of her middle, along and across the landing area, and how far out on
// the final. Pure. Everything is true. DCS is asked for one unit after the other: where she was when it looked at the aircraft is worked out of her
// course and speed (`sampledAt`, seconds of the mission); without the two times a jet that stands is off by up to 12 m along her course at 24 kt.
//   Aircraft { lat, lon, altM, courseDeg, kt, climbMs, sampledAt? }      courseDeg and kt null when DCS sent no velocity
//   Place { aheadM, rightM         from her middle
//           alongM, acrossM        from the landing area's middle: along above 0 is past it, across above 0 right of its line
//           behindNm               out on the final, from the landing area's middle: `alongM` the other way round
//           rangeNm, altM, climbMs, kt
//           relKt                  its speed against the deck, null when unknown
//           offDeg                 its course against the landing direction, 0 to 180, null when unknown
//           isInHull, isInLandingArea, isAtDeck }     over the ship; over the landing area; as high as one that stands on deck

const { planeAt } = require('../plane.js');
const { angleDiff } = require('../../flight-runtime/nav.js');

const RAD = Math.PI / 180;
const M_PER_NM = 1852;
const HULL_MARGIN_M = 15; // of the samples' moments
const AREA_MARGIN_M = 5;  // a wing over the foul line
const AT_DECK_M = 3;
const LATE_S = 10;        // two looks farther apart tell nothing: DCS was paused, or started again

const vector = (deg, kt) => ({ east: kt * Math.sin(deg * RAD), north: kt * Math.cos(deg * RAD) });

/** East and north turned to along and right of `deg`. */
const turned = ({ east, north }, deg) => ({
  along: north * Math.cos(deg * RAD) + east * Math.sin(deg * RAD),
  right: east * Math.cos(deg * RAD) - north * Math.sin(deg * RAD),
});

/**
 * @param {{ lat, lon, headingDeg, courseDeg, kt, sampledAt? }} ship
 * @param {{ landingAreaDeg, shape }} deck the facility file's (schema-ships.js)
 * @returns {{ placeOf(aircraft): Place }}
 */
function frameOf(ship, { landingAreaDeg, shape }) {
  const plane = planeAt(ship);
  const area = shape.landingArea;
  const landingDeg = ship.headingDeg - landingAreaDeg;
  const own = vector(ship.courseDeg ?? ship.headingDeg, ship.kt);

  /** How many nautical miles she sailed between the look at her and the one at it. */
  function sailed({ sampledAt }) {
    const late = Number.isFinite(sampledAt) && Number.isFinite(ship.sampledAt) ? sampledAt - ship.sampledAt : 0, hours = Math.abs(late) <= LATE_S ? late / 3600 : 0;
    return { x: own.east * hours, y: own.north * hours };
  }

  function placeOf(aircraft) {
    const seen = plane.toXY(aircraft), by = sailed(aircraft), x = seen.x - by.x, y = seen.y - by.y;
    const from = turned({ east: x * M_PER_NM, north: y * M_PER_NM }, ship.headingDeg);
    const strip = turned({ north: from.along - area.aheadM, east: from.right - area.rightM }, -landingAreaDeg);
    const hasSpeed = aircraft.courseDeg !== null && aircraft.kt !== null;
    const v = hasSpeed ? vector(aircraft.courseDeg, aircraft.kt) : null;
    return {
      aheadM: from.along, rightM: from.right, alongM: strip.along, acrossM: strip.right, behindNm: -strip.along / M_PER_NM,
      rangeNm: Math.hypot(x, y), altM: aircraft.altM, climbMs: aircraft.climbMs, kt: aircraft.kt,
      relKt: v ? Math.hypot(v.east - own.east, v.north - own.north) : null,
      offDeg: hasSpeed ? angleDiff(aircraft.courseDeg, landingDeg) : null,
      isInHull: from.along >= shape.sternM - HULL_MARGIN_M && from.along <= shape.bowM + HULL_MARGIN_M && Math.abs(from.right) <= shape.halfWidthM + HULL_MARGIN_M,
      isInLandingArea: Math.abs(strip.along) <= area.lengthM / 2 && Math.abs(strip.right) <= area.widthM / 2 + AREA_MARGIN_M,
      isAtDeck: Math.abs(aircraft.altM - shape.restM) <= AT_DECK_M,
    };
  }
  return { placeOf };
}

module.exports = { frameOf };
