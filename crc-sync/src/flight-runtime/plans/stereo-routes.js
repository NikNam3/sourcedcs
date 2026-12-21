'use strict';

// The stereo routes OPS files from (docs/wip/DES-STEREO.md §5): the SOT's routes.stereo, followed with
// sim/collection-follower.js and kept in memory. crc-sync keeps no table of its own: with no answer there are none, and an
// answer the sot-client marks `old` still serves (the SOT checks the plan filed from it). A record is
// `{ route, departure, destination, altitude: { unit, value }, active, description? }`, its key the route's name.
//   start(sot) / stop()   follow, stop following (app/sot-collections.js's followers)
//   answered()            whether an OK answer (fresh or old) is kept
//   active()              the routes offered, in key order: `{ name, route, departure, destination, altitude }` (never the
//                         description, which is shown and filed nowhere, H138 U4)
//   byName(name)          the record with its `active` flag, or null: "unknown" and "inactive" are two refusals

const { followCollection } = require('../../sim/collection-follower');

const DOMAIN = 'routes';
const ITEM = 'stereo';

/** @param {{ onChange: () => void }} d called after every answer read */
function createStereoRoutes({ onChange }) {
  let follower = null;
  let byKey = new Map();

  function read(known) {
    byKey = new Map(known.state === 'OK' ? known.value.map(({ key, record }) => [key, record]) : []);
    onChange();
  }

  const offered = ([name, { route, departure, destination, altitude }]) => ({ name, route, departure, destination, altitude });

  return {
    start(sot) { follower = followCollection({ sot, domain: DOMAIN, item: ITEM, onAnswer: read }); },
    stop() { follower?.stop(); follower = null; byKey = new Map(); },
    answered: () => follower?.last()?.state === 'OK',
    active: () => [...byKey].filter(([, r]) => r.active === true).map(offered),
    byName: (name) => (byKey.has(name) ? { ...byKey.get(name) } : null),
  };
}

module.exports = { createStereoRoutes };
