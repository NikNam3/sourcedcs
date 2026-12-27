'use strict';

// The numbers of a ship's route, in one place (docs/superpowers/specs/2026-12-24-carrier-facsfac-design.md §5, 5a; ADR 0228). NM,
// knots, minutes, degrees. `measured` is the DCS test of 2026-12-25, `local` is ours, without a source. The gap between two
// windows, the lock before a recovery and the usual least wind are the air plan's (flight/ship/limits.js), not repeated here.

const SHIP = Object.freeze({
  // the ship
  turnRadiusNm: 0.5,       // measured: she turns in 0.36 by herself, escorts in less
  turnKt: 15,              // measured with that radius
  maxKt: 30,
  steerageKt: 5,           // local: slower she does not answer the helm
  // the wind down the landing area
  targetWindKt: 27,        // local; the optimum is in the Aircraft Recovery Bulletins, not public
  lessWindKt: Object.freeze([24, 22]), // local: taken when the target does not fit
  maxCrossKt: 7,           // LSO NATOPS 8.5: more needs the commanding officer
  windEnterKt: 0.5,        // local: a ship holds no speed to the tenth: so far under the limits the wind still becomes right,
  windLeaveKt: 1.5,        // and so far it stays right
  lightWindKt: 7,          // local: below it she makes the wind herself, straight ahead
  gustShare: 0.5,          // local: this share of a gust is taken off the target
  deckAirShare: 1.157,     // measured on two days: the wind at her deck (20 m) against the mission's ground wind
  // what she does, out of her course (state page C)
  turnLookSec: 10,         // local: more than turningDeg within it, she turns
  turningDeg: 2,           // local: in her own turn it is about 5
  straightSec: 20,         // local: less than straightDeg within it, she sails straight again
  straightDeg: 1,          // local
  areaEmptySec: 3,         // local: nobody in the landing area for so long, it is clear
  missingSec: 30,          // local: so long away while the rest of the picture is there, a unit is gone from DCS
  // a jet at her (measured/jet.js), local where it does not say otherwise
  jet: Object.freeze({
    taxiKt: 40,            // against the deck: slower and at its height, it is on deck
    flyingKt: 80,
    deckSec: 2, leftSec: 1, beginSec: 3, // so long it must be so
    finalNm: 10,           // state page A10
    finalCourseDeg: 20, finalWedgeDeg: 5, finalHalfNm: 0.15,
    approachKt: 220,       // over the ground: faster it is not on approach (350 kt for the break),
    slopeDeg: 3.5, topDeg: 4.5, topM: 50, // her glidepath (LSO NATOPS), and how high over it is still an approach
    climbM: 10,            // so far over the glidepath a climb is a wave off, under it a correction
    sinkMs: 1,             // going down faster than this begins a final,
    climbMs: 2, awaySec: 5, // climbing faster, or not lined up, so long ends it,
    passNm: 3,             // and is a pass when it came so near
    patternNm: 3, patternM: 230, downwindDeg: 150, // 600 ft on the downwind (CV NATOPS 6.2), 800 for the break
    touchM: 2,             // over the height at rest (measured: 22 m on every spot)
    launchMin: 3,          // so long after a launch no low altitude alert
  }),
  newSec: 10,              // local: a jet seen for a shorter time may have been on its approach before crc-sync started
  // a leg into the wind
  steadyMin: 5,            // local (state page C4)
  shareMin: 25,            // local: windows nearer together than this share a leg
  heldMin: 2,              // local (W7): under a jet on its way down she is planned so far at a time
  goAroundMin: 6,          // local: room after a recovery for one more go-around
  cutStepMin: 5,           // local
  alarmEdgeMin: 15,        // local (H4): held by a jet and so near the edge of her sea, BRIDGE is told
  // her area
  aheadNm: 15,             // local: airspace ahead of her on a leg
  sternNm: 39,             // a stack to 24,000 ft: 1 NM for 1,000 ft, and 15 (CV NATOPS 6.4.1.1)
  sternFanDeg: 5,          // local: to both sides of the final bearing
  waterNm: 2,              // local: on her way back in from outside her area
  coastNm: 12,             // local: territorial sea
  // nothing to do
  idleKt: 10,              // local
  idleLegNm: Object.freeze([8, 4, 2]), // local: the longest that fits
  idleBeforeMin: 150,      // local: with longer than this to go she laps first,
  leaveIdleMin: 120,       // local: and leaves so long before
  idleAfterMin: 300,       // local: a route goes on so long, should crc-sync stop
  // her route while she sails it
  offRouteNm: 0.5,         // local: farther off, ahead or behind, it is made again from where she is
  onLegDeg: 20,            // local: heading so near a leg's course, she is on it
  leastRouteMin: 60,       // local: a route shorter than this is made again
  // the formation
  axisDegPerMin: 1.5,      // local: how fast the stations go round to a new course while there is time
  closingKt: 14,           // local; measured with it: 1.6 NM in 7 to 9 minutes, 5 NM in 22 to 26
  planClosingKt: 12,       // measured: what an escort really closes with, its turns included
  inStationNm: 0.15,       // state page S1, measured
  offStationNm: 0.3,       // state page S2
  escortKt: Object.freeze({ min: 4, max: 30 }),
  escortTurnDegPerMin: 60, escortKtPerMin: 27, // measured: how fast a ship of DCS turns and gains speed (the cruiser)
  ktPerNmBehind: 40,       // measured with it: so much faster for each NM behind along her track
  holdOffNm: 1,            // told to the human, not confirmed: between two ships
  holdOffGuideNm: 0.5,     // the same, from the carrier: a plane guard is at 0.55
  fairwayNm: 8,            // local: the approach and departure path that escorts keep clear of,
  fairwayHalfNm: 0.5,      // local: to each side. The escort astern is 0.8 beside the final
});

module.exports = { SHIP };
