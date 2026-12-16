'use strict';
/* The Casdoor logins the site has seen: {[sub]: {sub, name, callsign, registered_at}}. */
const { openJson } = require('./json-store');
const { ok, done, refused } = require('./answers');

const file = openJson('pilot-registry.json', {});
const NOT_FOUND = refused(404, 'Pilot not found');

async function all() {
  return ok(file.get());
}

async function get(sub) {
  return ok(file.get()[sub] ?? null);
}

/* Adds a login; a known one stays as it is. */
async function register({ sub, name, callsign }) {
  const accounts = file.get();
  if (accounts[sub]) return done(accounts[sub]);
  const account = { sub, name, callsign, registered_at: new Date().toISOString() };
  return file.put({ ...accounts, [sub]: account }) || done(account);
}

/* Changes the display name and callsign, whichever is given. */
async function rename(sub, { name, callsign }) {
  const accounts = file.get();
  if (!accounts[sub]) return NOT_FOUND;
  const account = { ...accounts[sub] };
  if (name !== undefined) account.name = name;
  if (callsign !== undefined) account.callsign = callsign;
  return file.put({ ...accounts, [sub]: account }) || done(account);
}

async function remove(sub) {
  const { [sub]: removed, ...rest } = file.get();
  if (!removed) return NOT_FOUND;
  return file.put(rest) || done({ sub });
}

module.exports = { all, get, register, rename, remove };
