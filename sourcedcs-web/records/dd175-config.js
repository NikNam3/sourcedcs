'use strict';
/* The flight plan settings, for DD175 and DD1801 alike: the squadron whose
   members are the controllers, and the Discord channel filed plans go to. */
const { openJson } = require('./json-store');
const { ok, done } = require('./answers');

const file = openJson('flight-plans-config.json', {}, {
  upgrade: raw => ({ ...raw, controllerSquadron: raw.controllerSquadron || '', notifyChannelId: raw.notifyChannelId || '' }),
});

async function get() {
  return ok(file.get());
}

async function set({ controllerSquadron, notifyChannelId }) {
  const config = { ...file.get(), controllerSquadron, notifyChannelId };
  return file.put(config) || done(config);
}

module.exports = { get, set };
