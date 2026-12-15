'use strict';
/* Applications that did not reach Discord. */
const { openJson } = require('./json-store');
const { ok, done } = require('./answers');

const file = openJson('applications.json', []);

async function list() {
  return ok(file.get());
}

async function add(application) {
  return file.put([...file.get(), application]) || done(application);
}

module.exports = { list, add };
