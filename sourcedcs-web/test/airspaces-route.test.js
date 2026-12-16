'use strict';
/* /api/airspaces: the definitions, in the SOT (docs/adr/0182). */
const test = require('node:test');
const assert = require('node:assert/strict');
const { tokens, boot } = require('./helpers-routes');
const { airspaceSot, clash, ASOF, MOAE } = require('./helpers/airspace-sot');

async function withApp(fn) {
  const h = await boot();
  try { await fn(h, airspaceSot(h.fake)); } finally { h.stop(); }
}

const { origin: _o, handSet: _h, ...RECORD } = MOAE;

test('any member reads the theaters and the airspaces, nobody without a login', () => withApp(async (h) => {
  assert.equal((await h.call('GET', '/airspaces')).status, 401);
  const r = await h.call('GET', '/airspaces', tokens.member);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { theaters: ['Caucasus', 'Syria'], airspaces: [{ key: 'Syria/MOAE', record: MOAE, version: 3 }] });
  assert.equal(r.headers.get('x-sot-as-of'), null);
}));

test('an admin or a squadron lead creates, changes and deletes one, as themselves', () => withApp(async (h) => {
  const west = { ...RECORD, airspaceId: 'MOAW', name: 'MOA West' };
  const made = await h.call('POST', '/airspaces', tokens.admin, { record: west });
  assert.equal(made.status, 201);
  assert.deepEqual(made.body, { key: 'Syria/MOAW', version: 1 });
  const changed = await h.call('PUT', '/airspaces/Syria/MOAE', tokens.lead, { record: RECORD, version: 3 });
  assert.equal(changed.status, 200);
  assert.deepEqual(changed.body, { key: 'Syria/MOAE', version: 4 });
  assert.equal((await h.call('DELETE', '/airspaces/Syria/MOAE', tokens.admin, { version: 4 })).status, 200);
  assert.deepEqual(h.fake.sends.map(s => s.body), [
    { op: 'put', key: 'Syria/MOAW', record: west, expect: 'absent' },
    { op: 'put', key: 'Syria/MOAE', record: RECORD, expect: { version: 3 } },
    { op: 'delete', key: 'Syria/MOAE', expect: { version: 4 } },
  ]);
  assert.deepEqual(h.fake.sends[0].actor, { sub: 'u-admin', name: 'Admin Name' });
  assert.ok(h.fake.sends.every(s => s.domain === 'airspaces' && s.item === 'all'));
}));

test('a member changes nothing', () => withApp(async (h) => {
  for (const [method, path] of [['POST', '/airspaces'], ['PUT', '/airspaces/Syria/MOAE'], ['DELETE', '/airspaces/Syria/MOAE']]) {
    assert.equal((await h.call(method, path, tokens.member, { record: RECORD, version: 3 })).status, 403, method);
  }
  assert.equal(h.fake.sends.length, 0);
}));

test('a change without the version it was made on is 400, and so is one without a record', () => withApp(async (h) => {
  for (const version of [undefined, 0, '3', 1.5]) {
    assert.equal((await h.call('PUT', '/airspaces/Syria/MOAE', tokens.admin, { record: RECORD, version })).status, 400);
    assert.equal((await h.call('DELETE', '/airspaces/Syria/MOAE', tokens.admin, { version })).status, 400);
  }
  assert.equal((await h.call('POST', '/airspaces', tokens.admin, {})).status, 400);
  assert.equal((await h.call('PUT', '/airspaces/Syria/MOAE', tokens.admin, { record: [], version: 3 })).status, 400);
  assert.equal(h.fake.sends.length, 0);
}));

test('a refusal reaches the page with the booking in the way', () => withApp(async (h, ctl) => {
  ctl.refuse = { ...clash, error: 'A booking is running' };
  const r = await h.call('PUT', '/airspaces/Syria/MOAE', tokens.admin, { record: RECORD, version: 3 });
  assert.equal(r.status, 409);
  assert.deepEqual(r.body, { error: 'A booking is running', conflict: clash.conflict });
  ctl.refuse = { ok: false, status: 400, error: 'invalid body', detail: 'name must be 1 to 40 characters' };
  const bad = await h.call('POST', '/airspaces', tokens.admin, { record: RECORD });
  assert.deepEqual([bad.status, bad.body], [400, { error: 'name must be 1 to 40 characters' }]);
}));

test('with the SOT away the list is old and marked, and no change is made', () => withApp(async (h) => {
  await h.call('GET', '/airspaces', tokens.member);
  h.fake.setDown(true);
  const old = await h.call('GET', '/airspaces', tokens.member);
  assert.equal(old.status, 200);
  assert.equal(old.headers.get('x-sot-as-of'), ASOF);
  const put = await h.call('PUT', '/airspaces/Syria/MOAE', tokens.admin, { record: RECORD, version: 3 });
  assert.deepEqual([put.status, put.body], [503, { error: 'airspaces unavailable' }]);
  h.req('sot').setSotForTest(null);
  assert.equal((await h.call('GET', '/airspaces', tokens.member)).status, 503);
  assert.equal((await h.call('POST', '/airspaces', tokens.admin, { record: RECORD })).status, 503);
}));
