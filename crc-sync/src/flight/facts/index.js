'use strict';

// The fact registries (STATE-MODEL-PLAN-S1 Task 1, ruling R3): name -> module, each made by defineFact. A task adds
// one line per module it builds, `require('./<file>.js'),`, to its list and nothing else, so parallel lanes merge by
// keeping both sides. Order does not matter; a name registered twice stops the load.
//   FLIGHT_FACTS: every flight carries all of them (DES §5.1, §5.2).
//   SHIP_AIRCRAFT_FACTS: every ship aircraft carries all of them (ADR 0220), in ./ship-aircraft/.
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
  require('./due-regard.js'),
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
  require('./place/ship-numbers.js'),
  require('./place/ship-order.js'),
  require('./place/own-formations.js'),
  require('./place/deck-jets.js'),
  require('./place/deck-crew.js'),
  require('./place/deck-teams.js'),
  require('./place/deck-first.js'),
  require('./place/deck-lights.js'),
]);

const SHIP_AIRCRAFT_FACTS = registry('shipAircraft', [
  require('./ship-aircraft/launch.js'),
  require('./ship-aircraft/recovery.js'),
  require('./ship-aircraft/tanker.js'),
]);

/** The place facts no client is sent (fact-kit.js isServerOnly), and whether an item changes only those. */
const SERVER_ONLY = Object.freeze(Object.values(PLACE_FACTS).filter(f => f.isServerOnly).map(f => f.name));
const isServerOnly = (item) => item.changes.length > 0 && item.changes.every(({ ref }) => ref.type === 'fact' && SERVER_ONLY.includes(ref.fact));

module.exports = { FLIGHT_FACTS, PLACE_FACTS, SHIP_AIRCRAFT_FACTS, SERVER_ONLY, isServerOnly };
