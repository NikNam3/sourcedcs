'use strict';

// The numbers of the rescue helicopter's flying, in one place (docs/adr/0230). NM, knots, feet, degrees, pounds. `local` is ours; nothing was measured in DCS yet.
// CV NATOPS is NAVAIR 00-80T-105 of 15 July 2004.

const RESCUE = Object.freeze({
  // the plane guard's pattern, CV NATOPS 3.6.2 and figure 3-3: right-hand on the starboard side, by day and by night (5.4)
  fromDeg: 45, toDeg: 110, // relative to her course, the lines it goes out and comes back on
  abeamNm: 1,              // its inner leg
  arcNm: 3,                // its outer turn: 3 to 5 NM, the nearest one
  altFt: 300,
  kt: 80,                  // 5.2.3; over the ground is local
  // onto it
  asternNm: Object.freeze([Object.freeze([-1.5, -1.5]), Object.freeze([-2, 0.5])]), // local: ahead and right of her; from the port side round her stern, never across her bow
  onItNm: 0.3, leadNm: 0.5, // local: so near it is on it already, and the first place it is given then
  lookMin: 25,             // as the tanker's: one long order
  detail: Object.freeze({ stepSec: 2, stepDeg: 20, stepNm: 1.5, turnDeg: 1 }), // round-ship.js
  // whether a way still holds (flown/keep-way.js), local
  keep: Object.freeze({ offNm: 0.4, lateSec: 120, againMs: 120_000, endsMs: 300_000, movedNm: 0.4, movedDeg: 10 }),
  // fuel, local: an SH-60 burns about 1200 lb an hour
  lowLb: 800,              // with it, it goes home between two windows
  dryLb: 400,              // with it, at any time
});

module.exports = { RESCUE };
