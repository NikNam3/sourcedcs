'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, tokens, jwt } = require('./helpers/boot');

const PILOTS = {
  'u-member': { sub: 'u-member', name: 'Member', callsign: 'VIPER', registered_at: '2026-01-01T00:00:00.000Z' },
  'u-x': { sub: 'u-x', name: 'X', callsign: 'GHOST', registered_at: '2026-01-02T00:00:00.000Z' },
};
const GRADE = { grade: 'G', notes: '', graded_at: '2026-01-01T00:00:00.000Z', graded_by: 'X' };
const start = (files = { 'pilot-registry.json': PILOTS }) =>
  boot({ routers: ['members', 'skill-tree', 'grading-requests'], files });
const pilots = async (h) => (await h.call('GET', '/skill-pilots', tokens.admin)).body;

test('a login is registered with its first request, and once', async () => {
  const h = await start({});
  try {
    const token = jwt({ sub: 'u-new', name: '(101st) John "VIPER"' });
    await h.call('GET', '/skill-grades', token);
    const first = (await pilots(h))['u-new'];
    assert.deepEqual([first.sub, first.name, first.callsign], ['u-new', '(101st) John "VIPER"', 'VIPER']);
    assert.ok(!isNaN(Date.parse(first.registered_at)));
    await h.call('GET', '/skill-grades', jwt({ sub: 'u-new', name: 'Other' }));
    assert.deepEqual((await pilots(h))['u-new'], first);
  } finally { h.stop(); }
});

test('many first requests at once lose no account', async () => {
  const h = await start({});
  try {
    const subs = Array.from({ length: 8 }, (_, i) => 'u-' + i);
    await Promise.all(subs.map(sub => h.call('GET', '/skill-grades', jwt({ sub, name: sub }))));
    const known = await pilots(h);
    assert.deepEqual(subs.filter(sub => !known[sub]), []);
  } finally { h.stop(); }
});

test('no token is 401, a broken one too', async () => {
  const h = await start();
  try {
    assert.deepEqual((await h.call('GET', '/skill-pilots')).body, { error: 'Authentication required' });
    const r = await h.call('GET', '/skill-pilots', 'nonsense');
    assert.deepEqual([r.status, r.body], [401, { error: 'Invalid token' }]);
  } finally { h.stop(); }
});

test('rename changes what is given and cuts the name at 64', async () => {
  const h = await start();
  try {
    const r = await h.call('PUT', '/skill-pilots/u-x/name', tokens.admin, { name: 'n'.repeat(70) });
    assert.deepEqual(r.body, { ...PILOTS['u-x'], name: 'n'.repeat(64) });
    assert.equal((await h.call('PUT', '/skill-pilots/u-x/name', tokens.admin, { callsign: 'BOO' })).body.callsign, 'BOO');
    const unknown = await h.call('PUT', '/skill-pilots/nobody/name', tokens.admin, { name: 'a' });
    assert.deepEqual([unknown.status, unknown.body.error], [404, 'Pilot not found']);
  } finally { h.stop(); }
});

test('removing a pilot removes their grades and requests, and nobody else\'s', async () => {
  const h = await start({
    'pilot-registry.json': PILOTS,
    'skill-grades.json': { 'u-member': { one: GRADE }, 'u-x': { one: GRADE } },
    'grading-requests.json': [{ id: 1, pilot_id: 'u-member', status: 'open' }, { id: 2, pilot_id: 'u-x', status: 'open' }],
  });
  try {
    assert.deepEqual((await h.call('DELETE', '/skill-pilots/u-member', tokens.admin)).body, { ok: true });
    assert.deepEqual(Object.keys(await pilots(h)), ['u-x', 'u-admin']);
    assert.deepEqual((await h.call('GET', '/skill-grades', tokens.admin)).body, { 'u-x': { one: GRADE } });
    assert.deepEqual((await h.call('GET', '/grading-requests', tokens.admin)).body.map(r => r.id), [2]);
    assert.equal((await h.call('DELETE', '/skill-pilots/u-member', tokens.admin)).status, 404);
  } finally { h.stop(); }
});

test('a removed pilot who comes back is registered again, without grades', async () => {
  const h = await start({ 'pilot-registry.json': PILOTS, 'skill-grades.json': { 'u-member': { one: GRADE } } });
  try {
    await h.call('DELETE', '/skill-pilots/u-member', tokens.admin);
    assert.deepEqual((await h.call('GET', '/skill-grades', tokens.member)).body, { 'u-member': {} });
    assert.notEqual((await pilots(h))['u-member'].registered_at, PILOTS['u-member'].registered_at);
  } finally { h.stop(); }
});

test('a login that cannot be registered still gets its answer', async () => {
  const h = await start({});
  try {
    h.req('json-file').saveJSON = () => { throw new Error('disk full'); };
    const r = await h.call('GET', '/skill-grades', tokens.member);
    assert.deepEqual([r.status, r.body], [200, { 'u-member': {} }]);
  } finally { h.stop(); }
});
