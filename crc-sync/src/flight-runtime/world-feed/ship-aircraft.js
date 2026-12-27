'use strict';

// Ship aircraft and flights that belong together, once a second (flight/ship-aircraft/link-due.js; ADR 0220): the ties the DCS unit
// shows, then a flight for each ship aircraft that needs one, with the beacon code of its side number, else one of its own. After the world feed's own pass, so
// a flight found on radar this second is tied before a second one is made for its jet.

const { linkInputs, flightsToMake } = require('../../flight/ship-aircraft/link-due.js');
const { createWorldSend } = require('./world-send.js');

/** @param {{ store, codes, lookupsFor: (world) => object, wallClock: { now() }, log: { warn } }} deps @returns {{ tick(): void }} */
function createShipAircraftFeed({ store, codes, lookupsFor, wallClock, log }) {
  const sender = createWorldSend({ store, log });

  function make(create) {
    const input = { source: 'world', create };
    if (sender.isHeldBack(input)) return;
    const drawn = create.beacon ? null : codes.allocate(`create ${create.callsign}`, { now: wallClock.now() });
    const item = sender.send({ source: 'world', create: drawn === null ? create : { ...create, beacon: drawn } });
    if (!item && drawn !== null) codes.release(drawn, wallClock.now());
  }

  function tick() {
    const before = store.world();
    for (const input of linkInputs(before, lookupsFor(before))) sender.send(input);
    const world = store.world();
    for (const create of flightsToMake(world, lookupsFor(world))) make(create);
    sender.endPass();
  }

  return { tick };
}

module.exports = { createShipAircraftFeed };
