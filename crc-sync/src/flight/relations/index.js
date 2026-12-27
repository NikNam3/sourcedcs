'use strict';

// The relation registry (STATE-MODEL-PLAN-S1 Task 10, ruling R3): kind -> module, each made by defineRelation. A task
// adds one line per module it builds, `require('./<file>.js'),`, and nothing else, so parallel lanes merge by keeping
// both sides. Order does not matter; a kind registered twice stops the load.

const { relationRegistry } = require('../relation-kit.js');

const RELATIONS = relationRegistry([
  require('./point-out.js'),
  require('./marsa.js'),
  require('./formation.js'),
  require('./visual-sep.js'),
  require('./follow.js'),
  require('./airspace-entry.js'),
  require('./tanking.js'),
]);

module.exports = { RELATIONS };
