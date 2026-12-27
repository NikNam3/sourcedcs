'use strict';

// Sends the ships their way in DCS (docs/adr/0224): all of them in one call every EVERY_MS, through the queue the aircraft use too
// (src/dcs-orders.js), patiently: an aircraft goes first. A call that finds no room is not kept: the next one says what is true then.

const { shipsRouteLua } = require('./dcs-ship-lua.js');

const EVERY_MS = 10_000; // measured with it

/** @param {{ orders: { canAsk, ask }, wallClock: { now() }, log: { warn } }} d */
function createDcsShips({ orders, wallClock, log }) {
  const said = new Map(); // unit name -> why it got no way, said once until it gets one
  let sentAt = -Infinity;

  function answered(names, left) {
    const why = new Map((Array.isArray(left) ? left : []).map(l => [l.name, l.why]));
    for (const name of names) {
      if (!why.has(name)) said.delete(name);
      else if (said.get(name) !== why.get(name)) {
        said.set(name, why.get(name));
        log.warn(why.get(name) === 'IN_A_GROUP' ? 'a ship is not steered: she shares her DCS group with others' : 'a ship is not steered: DCS has none of that name', { unit: name });
      }
    }
  }

  return {
    /** false once DCS has refused her; true until then. */
    takes: (name) => !said.has(name),
    isDue: () => wallClock.now() - sentAt >= EVERY_MS && orders.canAsk({ isPatient: true }),
    /** @param {{ name, points }[]} ships */
    send(ships) {
      if (!ships.length) return;
      const names = ships.map(s => s.name);
      if (orders.ask('steer the ships', shipsRouteLua(ships), (ok, answer) => { if (ok) answered(names, answer.left); }, { isPatient: true })) sentAt = wallClock.now();
    },
  };
}

module.exports = { createDcsShips };
