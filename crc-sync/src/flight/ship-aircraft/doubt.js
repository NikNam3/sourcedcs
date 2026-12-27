'use strict';

// `doubt` of the unlocated ones on their way down (unlocated.js), as Derived. Pure.
//   doubted(world, jet)    an unidentified jet is aboard: it may be any of them
//   settled(world, its)    one of them is found, or over: it takes one landing with it, the others may still be coming

const { input } = require('../effects/kit.js');
const { unlocatedAt } = require('./unlocated.js');

const isComing = (a) => a.facts.recovery.state === 'COMMENCED';
const doubtOf = (a) => a.facts.recovery.values.doubt;

const doubted = (world, jet) => (jet.flightId !== null ? [] : unlocatedAt(world, jet.ship).filter(isComing).map(a => input(a.id, 'recovery', 'doubt')));

const settled = (world, its) => (doubtOf(its) === 0 ? [] : unlocatedAt(world, its.ship).filter(a => a.id !== its.id && doubtOf(a) > 0)
  .map(a => input(a.id, 'recovery', 'settle')));

module.exports = { doubted, settled };
