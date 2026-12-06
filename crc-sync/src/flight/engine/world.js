'use strict';

// The world the engine works on (STATE-MODEL-PLAN-S1 shared shapes; ruling R1): every flight and place record,
// relation and request, keyed by id. Immutable: a change makes a new world. Task 14 adds its get/set helpers here.

/** @returns {{ flights: {}, places: {}, relations: {}, requests: {} }} a new, empty world */
function emptyWorld() {
  return { flights: {}, places: {}, relations: {}, requests: {} };
}

module.exports = { emptyWorld };
