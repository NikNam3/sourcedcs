'use strict';

// Everything the clock does at the ships, in order: the windows and what is open (due.js), then the flight deck (deck-due.js) and its launch list
// (deck-launch.js). Pure. The world feed asks once a second and again after each one it sent.
//   dueAtShips(world, lookups, now) -> Inputs, source `world`; only the first is certain to fit once another was applied

const { shipInputs } = require('./due.js');
const { deckInputs } = require('./deck-due.js');
const { launchDue } = require('./deck-launch.js');

const dueAtShips = (world, lookups, now) => [...shipInputs(world, lookups, now),
  ...lookups.shipIds().flatMap(ship => [...deckInputs(world, ship, lookups, now), ...launchDue(world, ship, lookups, now)])];

module.exports = { dueAtShips };
