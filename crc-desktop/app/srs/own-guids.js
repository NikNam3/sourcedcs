'use strict';
// The SRS GUIDs this app run sends under (docs/adr/0195). The first connection keeps `app` for the whole run, so a
// reload is the same client to the SRS server. Every further connection gets a fresh one each time it opens: the
// server mixes up a client that comes back under a GUID whose old connection it has not dropped yet. `has` knows them
// all, so our own voice is recognised whichever connection sent it.

const { makeSrsGuid } = require('./srs-guid');

/** @param {() => string} [make] injectable for tests */
function createOwnGuids(make = makeSrsGuid) {
  const all = new Set();
  const fresh = () => { const guid = make(); all.add(guid); return guid; };
  return { app: fresh(), fresh, has: (guid) => all.has(guid) };
}

module.exports = { createOwnGuids };
