'use strict';
/* What a Discord role means here: {[roleName]: {squadron?, role?}}. */
const { openJson } = require('./json-store');
const { ok, done } = require('./answers');

const file = openJson('discord-roles.json', {});

async function get() {
  return ok(file.get());
}

async function replace(mapping) {
  return file.put(mapping) || done(mapping);
}

module.exports = { get, replace };
