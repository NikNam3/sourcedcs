'use strict';

// The fact registries (STATE-MODEL-PLAN-S1 Task 1, ruling R3): name -> module, each made by defineFact. A task adds
// one line per module it builds, `require('./<file>.js'),`, to its list and nothing else, so parallel lanes merge by
// keeping both sides. Order does not matter; a name registered twice stops the load.
//   FLIGHT_FACTS: every flight carries all of them (DES §5.1, §5.2).
//   PLACE_FACTS:  a place carries the ones it is made with (DES §5.10), in ./place/.

const { registry } = require('../fact-kit.js');

const FLIGHT_FACTS = registry('flight', [
  require('./rules.js'),
  require('./plan.js'),
  require('./vfr-service.js'),
  require('./emergency.js'),
  require('./clearance.js'),
  require('./radar-id.js'),
  require('./frequency.js'),
  require('./control.js'),
  require('./vertical.js'),
  require('./speed.js'),
  require('./lateral.js'),
  require('./surface.js'),
  require('./pattern.js'),
]);

const PLACE_FACTS = registry('place', [
  require('./place/runway-status.js'),
  require('./place/release-switch.js'),
  require('./place/runway-use.js'),
  require('./place/atis.js'),
  require('./place/par-approach.js'),
  require('./place/air-plan.js'),
  require('./place/landing-area.js'),
  require('./place/catapult.js'),
  require('./place/flying-case.js'),
  require('./place/delta.js'),
]);

module.exports = { FLIGHT_FACTS, PLACE_FACTS };
