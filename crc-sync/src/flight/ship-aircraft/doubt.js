'use strict';

// `doubt` of the unlocated ones that have called (unlocated.js), as Derived. Pure.
//   doubted(world, jet)    an unidentified jet is aboard: it may be any of them
//   settled(world, its, ending)   one of them is found on deck, or over: it takes one landing with it, the others may still be coming. Not for one that is
//                          found flying or diverts: then the landing was another's. `ending`: the ids that end now

const { input } = require('../effects/kit.js');
const { unlocatedAt } = require('./unlocated.js');

const hasCalled = (a) => a.facts.recovery.state !== 'NONE';
const doubtOf = (a) => a.facts.recovery.values.doubt;

const doubted = (world, jet) => (jet.flightId !== null ? [] : unlocatedAt(world, jet.ship).filter(hasCalled).map(a => input(a.id, 'recovery', 'doubt')));

const settled = (world, its, ending = [its.id]) => (doubtOf(its) === 0 ? [] : unlocatedAt(world, its.ship).filter(a => !ending.includes(a.id) && doubtOf(a) > 0)
  .map(a => input(a.id, 'recovery', 'settle')));

module.exports = { doubted, settled };
