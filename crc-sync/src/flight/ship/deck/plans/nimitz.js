'use strict';

// The flight deck of a Nimitz ship in metres: `f` ahead of her middle and `r` right of it (DCS's own point of her), headings `h` in degrees
// from the bow, clockwise. Data only; what is done with it is in geometry.js. Measured for the panel's approved mockup from DCS's ship and two
// photos from above (docs/superpowers/specs/CARRIER-HANDOFF.md, "FLIGHT DECK").
//   hull, island   outlines · landingArea its middle line's point, angle and half width, `untilF` where it leaves the deck
//   catapults      where a jet stands to be launched (the ground kept clear for it: catapult-area.js) · catapultOf  the one DCS sends an aircraft of its own to, by the spot it
//                  begins on (its USS_Nimitz_RunwaysAndRoutes.lua, GT.TaxiForTORoutes)
//   taxi           spot -> the way DCS's tanker took from there to its catapult, [ahead, right]: measured on the ship on 2026-12-28 (it launched and touched nothing). From a spot without one a
//                  way is searched
//   elevators      number -> the two places on it, its `opening` in the deck (as FLIGHT DECK draws it), and `isInLandingArea`: lowered it leaves a hole at the landing area's edge
//   spots          where DCS puts players, by its numbers: it takes the lowest one with nothing on it (1 to 4 are off on a server). `wide`: those an
//                  F-14 can use: on an elevator either (DCS put one on 6 on 2026-12-27). `beside`: what stands so near that an F-14 shuts it
//   places         where cold jets are parked, by name; a spot's name is its number. The starboard bow row is 2.6 m aft and 3 m in of the photo's, where a
//                  Hornet's wheels are on the deck (tried in DCS); the port one is moved the same way, not tried
//                  They are names for HANDLER, and draw a jet he drops near one; crc-sync looks for places itself (layout.js). A jet launched from catapult 1 with its wings open
//                  reaches F1 and F2 (a tanker hit a Hawkeye on F1 on 2026-12-28)
//   keep           the spots left free for players, for each thing the deck can be set for. 7 and 8 are in none for a recovery: the rescue helicopter stands there
//   packs          how cold jets are packed for each: the parts of the deck they stand on (`within`), on which heading, and what a place costs by its metres ahead and right (`from`),
//                  the cheapest first; `plus` puts one part after another. Or `rows`: drawn places [for this type, f, r, h, rank], the first one first; then nobody parks anywhere else, and one
//                  of a higher rank stands before one of a lower rank that is near: it is filled later. Not tried in DCS
//   liftFirst      the elevator that is worked first, for each thing the deck can be set for
//   upM            the flight deck's height in DCS's numbers · hangar  the same for its floor (level from 50 m ahead to 120 m behind her middle); where jets stand there,
//                  their tails to the port wall, those first that leave the lane to starboard and every elevator free; `hull` where wheels may be, the elevators with it. Walls after
//                  the ship's drawings, not measured in DCS
//   helicopters    `spots`: where DCS puts a helicopter, the lowest free one first (its USS_Nimitz_RunwaysAndRoutes.lua, HelicopterSpawnTerminal); `rescueSpot`: the one for the rescue
//                  helicopter: aft on the port side, the only one there clear of the landing area and of every catapult (docs/adr/0230). Spots 7 and 8 and elevator 4 are under it
//   teams          where tugs and people wait (docs/adr/0237): `tugs` round the island, only at the beginning: later each is parked near where it was needed last (crew/lee.js); weapons `carts` at the starboard edge behind the island;
//                  `people` of the catapults ahead of the island: nothing is parked there, whatever the deck is set for, and no launch reaches there;
//                  `others` where those of no catapult are at the beginning, along the island; `groups` near where each kind of them rather passes the time; `racks` at the deck's edge the tow bars of jets
//                  that fly, clear of the landing area, the catapults and the elevators
//                  `stations` where they work at a catapult, a yellow shirt first, then [ahead, right] of four white and green ones; `landing` who stands where while jets land: a yellow shirt and
//                  two hook runners outside the foul line, two LSOs on their platform (CV NATOPS 6.3). Not DCS's own places yet
//   landing        where jets park after landing, in DCS's order (guide p. 101)

const SPOTS = {
  5: [-11, 34, -90], 6: [-23, 34, -90], 7: [-96, -34, 90], 8: [-108, -34, 90], 9: [-90, 34, -90], 10: [-102.5, 34, -90], 11: [35, 34, -90], 12: [23, 34, -90],
  13: [6, 32.5, -90], 14: [-118, 28, -65], 15: [-129.2, 26.2, -52], 16: [-141.2, 24.2, -35],
};

const HANGAR = Array.from({ length: 17 }, (_, i) => [43.5 - i * 10.05, -6.5, 90]);
const HANGAR_HULL = [[48, -13], [48, 13.5], [42.5, 13.5], [42.5, 38], [18.5, 38], [18.5, 13.5], [-4.5, 13.5], [-4.5, 38], [-29.5, 38], [-29.5, 13.5], [-85, 13.5], [-85, 38], [-110, 38], [-110, 13.5], [-119, 13.5], [-119, -13],
  [-113, -13], [-113, -38], [-90, -38], [-90, -13]];

// The parts of the deck jets are packed on: the bow, the edge to starboard ahead of the island and behind it, and to port beside the landing area
const STERN = [[-175, -45], [-45, -45], [-45, 45], [-175, 45]], BOW = [[60, -45], [175, -45], [175, 20], [60, 20]], AHEAD = [[-60, 12], [100, 12], [100, 40], [-60, 40]], AFT = [[-112, 12], [-60, 12], [-60, 40], [-112, 40]], PORT = [[-160, -45], [60, -45], [60, -20], [-160, -20]];

// The deck ready for a launch as the human drew it (2026-12-30): rows round its edges, two lanes free along its middle, elevators 2 and 3 and all four catapults free. The deepest first
const LAUNCH_ROWS = [
  ['FA18', -156.5, -13.5, 50, 0], ['FA18', -156.5, -3, 0, 1], ['F14', -75, -34, 95, 1], ['FA18', -135.5, -15.5, 70, 2], ['FA18', -141, 23.5, -35, 2],
  ['E2', -96.5, -4, -90, 2], ['FA18', -86, -5, -90, 2], ['FA18', -108, -34, 90, 2], ['FA18', -95.5, -34, 90, 2], ['FA18', -84.5, -34, 90, 2],
  ['F14', 41, 34, -135, 2], ['FA18', -156, 7, 0, 3], ['FA18', -155.5, 17.5, -10, 3], ['FA18', -146, -15, 70, 3], ['FA18', -56.5, 14, -90, 3], ['FA18', -46.5, 13, -90, 3], ['FA18', -125, -16.5, 70, 3],
  ['FA18', -129, 25.5, -50, 3], ['FA18', -118.5, 27, -60, 3], ['E2', -75, -5.5, -90, 3], ['S3', -64.5, 2, -90, 3], ['F14', 67, 34, 180, 3],
  ['F14', 29, 35, -90, 3], ['F14', 16, 35, -90, 3], ['F14', 3, 35, -90, 3],
];

module.exports = {
  hull: [[171, -12.6], [173, 13], [150, 15.2], [113, 18.6], [95, 20.2], [70.5, 38], [-87, 38], [-111, 37], [-113, 31], [-126, 30.6], [-143, 27.8], [-149, 21], [-159, 21.4], [-161, -17], [-122.5, -19.6],
    [-117.2, -38.4], [13, -37.8], [22, -39.2], [35, -41.2], [64.5, -41.2], [94, -19.2], [102, -18.2], [150, -14.4]],
  island: [[-64, 24.7], [-41.6, 23.6], [-35.5, 25.3], [-35, 38.5], [-44, 41.5], [-71, 42], [-76.6, 38], [-74, 31], [-66, 30]],
  landingArea: { f: -45, r: -10.5, deg: 9.14, halfWidth: 12.4, untilF: 75 },
  catapults: { 1: [60, 18, -5.7], 2: [58.8, -3.8, -2], 3: [-37.4, -20.2, -5], 4: [-56.2, -32.9, 0] },
  catapultOf: { 5: 1, 6: 2, 7: 3, 8: 4, 9: 1, 10: 2, 11: 1, 12: 2, 13: 2, 14: 1, 15: 3, 16: 4 },
  taxi: { 5: [[-11, 34], [-11, 30], [6, 9], [32, 8], [36, 11], [43, 19], [49, 19], [55, 19], [59, 18]] },
  elevators: {
    1: { places: ['11', '12'], opening: [[16.8, 38], [16.8, 20.7], [39, 20.7], [39.3, 29.5], [44.6, 38]] },
    2: { places: ['5', '6'], opening: [[-31.2, 38], [-31, 20.7], [-9, 20.7], [-8.6, 29.5], [-3.4, 38]] },
    3: { places: ['9', '10'], opening: [[-111.5, 32], [-109.6, 25], [-109.8, 20], [-88.2, 20], [-86.6, 30], [-84, 38], [-111.5, 38]] },
    4: { places: ['7', '8'], opening: [[-114.2, -38.4], [-114.4, -22.4], [-93.4, -22.2], [-88.2, -38.2]], isInLandingArea: true },
  },
  spots: SPOTS,
  wide: [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 16],
  beside: { 5: [6], 6: [5], 7: [8], 8: [7], 9: [10], 10: [9], 11: [12], 12: [11], 14: [15], 15: [14, 16], 16: [15] },
  places: {
    ...SPOTS,
    BS1: [148.3, 10.5, -131], BS2: [135, 11, -131], BS3: [122, 11.8, -131], BS4: [109.3, 12.8, -131], BS5: [96.6, 14, -131], BS6: [84, 15.5, -131], BS7: [77, 26.5, -122],
    BP1: [150, -8, 148], BP2: [135, -7, 148], BP3: [120, -6, 148], BP4: [105, -6, 148], BP5: [90, -6, 148], BP6: [73.6, -4, 148],
    F1: [66, 33, -90], F3: [46, 33, -90], F2: [50, 27, -90], I1: [-53, 17, -90], I2: [-79.3, 25.5, -90], S1: [-127, -14.5, -9], S2: [-149.5, -12, -9],
    L1: [-150, -1, -9], L2: [-150, 10, -9],
  },
  keep: { LAUNCH: [5, 6], RECOVERY: [5, 6], BOTH: [5, 6] },
  liftFirst: { LAUNCH: '3', RECOVERY: '1', BOTH: '1' },
  open: [-20, 4, 0],
  packs: {
    LAUNCH: [{ rows: LAUNCH_ROWS, within: STERN }, { within: AHEAD }],
    RECOVERY: [{ h: 180, from: [-1, 0.02], plus: 170, within: BOW }, { h: -90, from: [-0.3, -1], plus: 170, within: AHEAD }, { h: 90, from: [-0.2, 1], plus: 220, within: PORT }, { h: -90, from: [-0.3, -1], plus: 260, within: AFT }],
    BOTH: [{ h: -90, from: [-0.3, -1], within: AHEAD }, { h: 90, from: [-0.2, 1], plus: 20, within: PORT }, { h: -90, from: [-0.3, -1], plus: 60, within: AFT }],
  },
  upM: 22,
  hangar: { upM: 10.7, places: HANGAR, hull: HANGAR_HULL, island: [] },
  helicopters: { spots: { 1: [147, -0.2], 2: [113, -10.3], 3: [55, -31.5], 4: [20.6, -28.8], 5: [-8.9, -28.8], 6: [-39.7, -28.8], 7: [-100.6, -31], 8: [-94.8, 32.2] }, rescueSpot: { LAUNCH: 8, RECOVERY: 7, BOTH: 7 } },
  teams: {
    tugs: [[-69, 24.5], [-78, 21], [-32, 24], [-37, 20], [-31, 32], [-50, 20], [-60, 21]],
    carts: [[-79.6, 33.4], [-79.6, 36.1]],
    people: { 1: [[-42, 18.5], [-40, 18.5], [-38, 18.5], [-36, 18.5], [-34, 18.5], [-32.5, 18.5]], 2: [[-42, 20.5], [-40, 20.5], [-38, 20.5], [-36, 20.5], [-34, 20.5], [-32.5, 20.5]],
      3: [[-33.6, 26.6], [-32, 27.6], [-33.7, 28.7], [-32.1, 29.7], [-33.6, 30.8], [-32, 31.9]], 4: [[-33.7, 33], [-32.1, 34], [-33.6, 35.1], [-32, 36.2], [-33.7, 37], [-32.4, 25.4]] },
    others: {
      YELLOW: [[-41.5, 10.5], [-39.5, 10.5], [-37.5, 10.5], [-35.5, 10.5], [-33.5, 10.5], [-41, 12.5]],
      BROWN: [[-39, 12.5], [-37, 12.5], [-35, 12.5], [-33, 12.5], [-41.5, 14.5], [-39.5, 14.5], [-37.5, 14.5], [-35.5, 14.5], [-33.5, 14.5], [-41, 16.5], [-39, 16.5], [-37, 16.5]],
      WHITE: [[-35, 16.5], [-33, 16.5], [-83, 13], [-81, 13]], GREEN: [[-79, 13], [-82.5, 15], [-80.5, 15], [-78.5, 15]],
    },
    groups: { directors: [-37, 14], captains: [-34, 17], safety: [-76, 16], gear: [-78, 18], catapult1: [-38, 19], catapult2: [-36, 16], catapult3: [-86, 17], catapult4: [-40, 17] },
    racks: [[74.7, 33.5], [57, 36.8], [2, 36.8], [-115.5, 29.7], [-119.4, -26], [87.4, -22.6]], // provisional: the human will still mark them
    landing: { P41: [-88, 14.5], P45: [-84, 13.8], P46: [-80, 13.2], P43: [-119.6, -17.5], P44: [-121.4, -16.6] },
    stations: { 1: [[72, 25], [74, 11], [57, 26], [57, 10], [50, 24], [50, 12]], 2: [[72, 4], [74, -11], [57, 5], [57, -12], [50, 4], [50, -11]],
      3: [[-25, -13], [-23, -28], [-40, -12], [-40, -28], [-47, -13], [-47, -27]], 4: [[-44, -26], [-42, -36], [-59, -25], [-59, -36], [-66, -26], [-66, -35]] },
  },
  landing: [SPOTS[16], SPOTS[15], SPOTS[14], SPOTS[10], SPOTS[9], [-77.8, 26.5, -90], [-63.5, 18.2, -76], [-40.1, 16.8, -90]],
};
