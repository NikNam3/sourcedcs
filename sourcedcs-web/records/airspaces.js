'use strict';
/* The airspace definitions, in the SOT (airspaces.all, docs/adr/0182): one
   versioned record per airspace, keyed <theater>/<airspaceId>. The SOT holds
   every rule; a refusal comes back with its text and, when a booking is in the
   way, its `conflict`. Answers have the shapes of records/answers.js. */
const { getSot } = require('../sot');

const DOMAIN = 'airspaces';
const ITEM = 'all';
const NO_SOT = { state: 'NONE', reason: 'NOT_CONFIGURED' };

const keyOf = (record) => record.theater + '/' + record.airspaceId;

/* {theaters: [name], airspaces: [{key, record, version}]}, as old as the older of the two. */
async function list() {
  const sot = getSot();
  if (!sot) return NO_SOT;
  const [theaters, airspaces] = await Promise.all([sot.get('theaters', 'all'), sot.get(DOMAIN, ITEM)]);
  const missing = [theaters, airspaces].find(answer => answer.state !== 'OK');
  if (missing) return missing;
  return {
    state: 'OK',
    value: { theaters: theaters.value.map(row => row.key), airspaces: airspaces.value },
    asOf: theaters.asOf < airspaces.asOf ? theaters.asOf : airspaces.asOf,
    old: Boolean(theaters.old || airspaces.old),
  };
}

async function send(change, actor) {
  const sot = getSot();
  if (!sot) return { ok: false, status: 0, error: 'not configured' };
  return sot.send(DOMAIN, ITEM, change, actor);
}

function create(record, actor) {
  return send({ op: 'put', key: keyOf(record), record, expect: 'absent' }, actor);
}

/* `version` is the one the change was made on: the SOT refuses when another change came first. */
function replace(key, record, version, actor) {
  return send({ op: 'put', key, record, expect: { version } }, actor);
}

function remove(key, version, actor) {
  return send({ op: 'delete', key, expect: { version } }, actor);
}

module.exports = { keyOf, list, create, replace, remove };
