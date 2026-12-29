'use strict';

// The numbers of the recovery tanker's flying, in one place (docs/superpowers/specs/2026-12-26-recovery-tanker-design.md; ADR 0225). NM, knots, minutes, pounds.
// `measured` is the DCS test of 2026-12-26, `local` is ours. The eight minutes before a hawk are the controllers' (flight/ship/limits.js hawkMin).

const TANKER = Object.freeze({
  usualFt: 2500,             // CV NATOPS 6.10.1.2: the least at night and in Case III; DEPARTURE's altitude on the strip goes before it
  // round the ship, left-hand
  circleNm: 2.5,             // radius: the ship is on its right edge and all of it inside 5 NM (CV NATOPS fig. 6-13)
  racetrack: Object.freeze({ aheadNm: 8, asternNm: 3, abeamNm: 4 }), // its straight legs; with the turns 10 NM ahead and 5 astern (6.10.3)
  kt: 240,
  joinTurnsNm: Object.freeze([2.7, 2]), // how it turns to come onto a pattern; measured: 2 is the racetrack's own
  onItNm: 0.3, onItDeg: 25,  // local: so near and heading so, it is on the pattern already
  leadNm: 1,                 // local: the first place it is given on it
  stepSec: 2,                // a pattern is worked out this fine,
  stepDeg: 20, stepNm: 4,    // and gives a place this often (measured with it),
  turnDeg: 1,                // local: and where a turn begins and ends, more than this in a step
  lookMin: 25,               // measured: one long order; short ones throw a jet off the hose
  // beside a jet that passes the deck
  hawk: Object.freeze({
    aheadNm: 0.5, rightNm: 0.87,            // of the ship on her course: the jet's 2 o'clock, 1 NM
    lagSec: 6,                              // measured: so long until DCS has rolled in
    kts: Object.freeze([225, 235, 245, 255]), turnsNm: Object.freeze([2.7, 3.1, 3.6, 4.2, 5, 6]), runsNm: Object.freeze([1, 2, 3, 4.5, 6, 8, 10]),
    missSec: 4,                             // more early or late than this is no way
    beyondNm: 10, beyondKt: 230,            // local: straight on after it, for the jet joins there; then into the racetrack
  }),
  // fuel
  burnLbPerH: 3360,          // measured
  trapLb: 4400,              // measured (2026-12-29): an S-3B with 4,400 lb takes a wire, with 6,600 it floats over all four. What is more is dumped as it goes home
  homeLb: 4000,              // local: with it, it goes home: 20 minutes of approach, and two more passes
  // home in Case II and III: onto the final `fromNm` astern, level at `ft`; DCS lands it from `handNm` (measured 2026-12-29: from 7.5 and from 14 it flew straight in)
  final: Object.freeze({ ft: 1200, fromNm: 10, handNm: 9, toNm: 6.8, offNm: 1.5, offDeg: 20, gateNm: 6, passedNm: 1 }), // `gateNm`: DCS's own marshal is put there, inside where it is; `passedNm` ahead of her it has not trapped
  // the last mile, where the hook holds it (tools/dcs-ground/final.lua), measured on those that took a wire: down where its middle is so far behind the
  // landing area's, and so many metres higher for each metre before that
  touch: Object.freeze({ asternM: 43, slope: 0.0625 }),
  // how long a jet still needs to the deck
  approach: Object.freeze({ slowNm: 10, slowKt: 150, farKt: Object.freeze([200, 300]) }), // CV NATOPS 6.4: 250 kt to 10 NM; measured speed counts out there
});

module.exports = { TANKER };
