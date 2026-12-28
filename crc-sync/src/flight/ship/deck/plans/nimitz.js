'use strict';

// The flight deck of a Nimitz ship in metres: `f` ahead of her middle and `r` right of it (DCS's own point of her), headings `h` in degrees
// from the bow, clockwise. Data only; what is done with it is in geometry.js. Measured for the panel's approved mockup from DCS's ship and two
// photos from above (docs/superpowers/specs/CARRIER-HANDOFF.md, "FLIGHT DECK").
//   hull, island   outlines · landingArea its middle line's point, angle and half width, `untilF` where it leaves the deck
//   catapults      where a jet stands to be launched, and how long the track is
//   elevators      number -> the two places on it, and `isInLandingArea`: lowered it leaves a hole at the landing area's edge
//   spots          where DCS puts players, by its numbers: it takes the lowest one with nothing on it (1 to 4 are off on a server). `wide`: those an
//                  F-14 can use: on an elevator either (DCS put one on 6 on 2026-12-27). `beside`: what stands so near that an F-14 shuts it
//   places         where cold jets are parked, by name; a spot's name is its number. The starboard bow row is 2.6 m aft and 3 m in of the photo's, where a
//                  Hornet's wheels are on the deck (tried in DCS); the port one is moved the same way, not tried
//   order          for each thing the deck can be set for, the places in the order they are filled; `keep`: the spots left free for players. 7 and 8 are in none: the rescue helicopter stands
//                  there before a window (HANDLER may still tow a jet there)
//                  L1 and L2 are at the stern in the landing area, where jets are packed while nobody lands. A second row ahead of them would shut in all of 14 to 16.
//                  Ours, not tried in DCS
//                  R1 to R6 are one row ahead of the island, wing to wing; P1 and P2 stand behind catapult 4, which nobody uses while BOTH goes on. Not tried in DCS
//   zones          where display objects may stand so that players can taxi (DCS Supercarrier Operations Guide p. 105, good to about 2 m)
//   upM            the flight deck's height in DCS's numbers · hangar  the same for its floor (level from 50 m ahead to 120 m behind her middle); where jets stand there,
//                  their tails to the port wall, those first that leave the lane to starboard and every elevator free; `hull` where wheels may be, the elevators with it. Walls after
//                  the ship's drawings, not measured in DCS
//   helicopters    `spots`: where DCS puts a helicopter, the lowest free one first (its USS_Nimitz_RunwaysAndRoutes.lua, HelicopterSpawnTerminal); `rescueSpot`: the one for the rescue
//                  helicopter: aft on the port side, the only one there clear of the landing area and of every catapult (docs/adr/0230). Spots 7 and 8 and elevator 4 are under it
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

module.exports = {
  hull: [[171, -12.6], [173, 13], [150, 15.2], [113, 18.6], [95, 20.2], [70.5, 38], [-87, 38], [-111, 37], [-113, 31], [-126, 30.6], [-143, 27.8], [-149, 21], [-159, 21.4], [-161, -17], [-122.5, -19.6],
    [-117.2, -38.4], [13, -37.8], [22, -39.2], [35, -41.2], [64.5, -41.2], [94, -19.2], [102, -18.2], [150, -14.4]],
  island: [[-64, 24.7], [-41.6, 23.6], [-35.5, 25.3], [-35, 38.5], [-44, 41.5], [-71, 42], [-76.6, 38], [-74, 31], [-66, 30]],
  landingArea: { f: -45, r: -10.5, deg: 9.14, halfWidth: 12.4, untilF: 75 },
  catapults: { 1: [60, 18, -5.7], 2: [58.8, -3.8, -2], 3: [-37.4, -20.2, -5], 4: [-56.2, -32.9, 0] },
  catapultLength: 95,
  elevators: { 1: { places: ['11', '12'] }, 2: { places: ['5', '6'] }, 3: { places: ['9', '10'] }, 4: { places: ['7', '8'], isInLandingArea: true } },
  spots: SPOTS,
  wide: [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 16],
  beside: { 5: [6], 6: [5], 7: [8], 8: [7], 9: [10], 10: [9], 11: [12], 12: [11], 14: [15], 15: [14, 16], 16: [15] },
  places: {
    ...SPOTS,
    BS1: [146.4, 10.5, -131], BS2: [132.4, 11, -131], BS3: [119.4, 12, -131], BS4: [107.4, 13, -131], BS5: [96.4, 14, -131], BS6: [86.4, 16, -131], BS7: [82, 26.5, -122],
    BP1: [149.4, -8, 148], BP2: [135.4, -7, 148], BP3: [119.4, -6, 148], BP4: [105.4, -6, 148], BP5: [89.4, -6, 148], BP6: [73.4, -4, 148],
    F1: [66, 33, -90], F2: [50, 27, -90], I1: [-53, 17, -90], I2: [-81, 26, -90], S1: [-127, -14.5, -9], S2: [-149.5, -11.5, -9],
    L1: [-150, -1, -9], L2: [-150, 9.5, -9],
    R1: [15.6, 33.5, -90], R2: [25.2, 33.5, -90], R3: [34.8, 33.5, -90], R4: [44.4, 33.5, -90], R5: [54, 33.5, -90], R6: [63.6, 33.5, -90], P1: [-82, -33, 90], P2: [-72.4, -33, 90],
  },
  order: {
    LAUNCH: ['16', '15', '14', '10', '9', '13', '12', '11', 'S2', 'L1', 'L2', 'S1', 'I1', 'I2', 'F1'],
    RECOVERY: ['BS1', 'BS2', 'BS3', 'BS4', 'BS5', 'BS6', 'BP1', 'BP2', 'BP3', 'BP4', 'BP5', 'BP6', 'BS7', '11', '12', '13', 'F2', 'F1'],
    BOTH: ['13', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'P1', 'P2'],
  },
  keep: { LAUNCH: [5, 6, 7, 8], RECOVERY: [5, 6], BOTH: [5, 6] },
  packs: {
    LAUNCH: [{ h: -5, from: [1, 0.02], within: STERN }, { h: -90, from: [-0.2, -1], plus: 200, within: AHEAD }],
    RECOVERY: [{ h: 180, from: [-1, 0.02], plus: 170, within: BOW }, { h: -90, from: [-0.3, -1], plus: 170, within: AHEAD }, { h: 90, from: [-0.2, 1], plus: 220, within: PORT }, { h: -90, from: [-0.3, -1], plus: 260, within: AFT }],
    BOTH: [{ h: -90, from: [-0.3, -1], within: AHEAD }, { h: 90, from: [-0.2, 1], plus: 20, within: PORT }, { h: -90, from: [-0.3, -1], plus: 60, within: AFT }],
  },
  zones: {
    LAUNCH: [[[-142, -8], [-142, 15], [-158, 17], [-158, -7]], [[-121, -37], [-118, -37], [-117, -20], [-117, -17], [-121, -13], [-163, -6], [-166, -7], [-166, -14], [-164, -17], [-126, -21]],
      [[-46, 8], [-31, 16], [-31, 38], [-109, 38], [-116, 31], [-141, 29], [-145, 28], [-147, 25], [-147, 22], [-144, 21], [-114, 16], [-110, 16], [-107, 19], [-101, 19]],
      [[-1, 11], [2, 11], [10, 20], [15, 18], [18, 14], [21, 14], [25, 19], [32, 18], [41, 26], [47, 27], [53, 33], [72, 31], [77, 31], [78, 33], [69, 38], [-2, 38], [-5, 33], [-5, 18], [-2, 16]]],
    RECOVERY: [[[-120, -38], [-16, -38], [-14, -35], [-166, -12], [-164, -17], [-126, -21]],
      [[102, -18], [170, -12], [171, 11], [169, 13], [95, 19], [72, 38], [-82, 38], [-87, 30], [-87, 28], [-84, 27], [-82, 34], [-74, 35], [-71, 25], [-61, 26], [-57, 22], [-49, 20], [-45, 20], [-43, 24], [-37, 24],
        [-35, 18], [-17, 14], [16, 14], [26, 7], [31, -6]],
      [[2, -2], [10, -2], [8, 2], [-13, 3], [-13, 1]]],
  },
  upM: 22,
  hangar: { upM: 10.7, places: HANGAR, hull: HANGAR_HULL, island: [] },
  helicopters: { spots: { 1: [147, -0.2], 2: [113, -10.3], 3: [55, -31.5], 4: [20.6, -28.8], 5: [-8.9, -28.8], 6: [-39.7, -28.8], 7: [-100.6, -31], 8: [-94.8, 32.2] }, rescueSpot: 7 },
  landing: [SPOTS[16], SPOTS[15], SPOTS[14], SPOTS[10], SPOTS[9], [-77.8, 26.5, -90], [-63.5, 18.2, -76], [-40.1, 16.8, -90]],
};
