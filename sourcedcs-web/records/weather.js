'use strict';
/* The weather documents, in the SOT (domain weather, docs/adr/0192). The website
   passes them on and works nothing out. Each is one value, replaced whole.
   Answers have the shapes of records/answers.js. */
const { getSot } = require('../sot');

const DOMAIN = 'weather';
const NO_SOT = { state: 'NONE', reason: 'NOT_CONFIGURED' };

async function get(item) {
  const sot = getSot();
  return sot ? sot.get(DOMAIN, item) : NO_SOT;
}

async function set(item, value, actor) {
  const sot = getSot();
  if (!sot) return { ok: false, status: 0, error: 'not configured' };
  return sot.send(DOMAIN, item, { op: 'set', value }, actor);
}

module.exports = { get, set };
