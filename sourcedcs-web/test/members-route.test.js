'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, tokens, until } = require('./helpers/boot');
const { DISCORD_ENV, fakeDiscord, guildMember } = require('./helpers/fake-discord');

const VACATION = { id: 'v1', from: '2020-01-01T00:00:00.000Z', until: '2020-01-08T00:00:00.000Z' };
const MEMBERS = {
  1: { id: '1', callsign: 'GHOST', username: 'ghost', globalName: 'Ghost', autoRole: 'Pilot', autoSquadron: '101', matched: true, active: true },
  2: { id: '2', callsign: 'ANVIL', username: 'anvil', globalName: 'Andy', role: 'Flight Lead', matched: true, vacations: [VACATION] },
};
const ACCOUNTS = {
  'u-andy': { sub: 'u-andy', name: 'Andy', callsign: 'HAMMER', registered_at: '2026-01-01T00:00:00.000Z' },
  'u-x': { sub: 'u-x', name: 'X', callsign: 'XRAY', registered_at: '2026-01-01T00:00:00.000Z' },
};
const start = (over, env) => boot({
  routers: ['members', 'roster'], files: { 'members.json': MEMBERS, 'pilot-registry.json': ACCOUNTS, ...over }, env,
});
const member = async (h, id) => (await h.call('GET', '/members', tokens.admin)).body.find(m => m.id === id);

test('the member list is sorted by callsign and fills what an old entry lacks', async () => {
  const h = await start();
  try {
    const { body } = await h.call('GET', '/members', tokens.admin);
    assert.deepEqual(body.map(m => m.callsign), ['ANVIL', 'GHOST']);
    const [anvil, ghost] = body;
    assert.deepEqual([anvil.role, anvil.autoRole, anvil.roleOverride, anvil.squadron, anvil.active], ['Flight Lead', 'Flight Lead', null, null, true]);
    assert.deepEqual(anvil.linkedPilot, { sub: 'u-andy', name: 'Andy', callsign: 'HAMMER' });
    assert.equal(anvil.nameMismatch, true);
    assert.deepEqual([ghost.vacations, ghost.linkedPilot, ghost.nameMismatch, ghost.lastSeen], [[], null, false, null]);
    assert.equal((await h.call('GET', '/members', tokens.member)).status, 403);
  } finally { h.stop(); }
});

test('squadron: set, then cleared back to the automatic one', async () => {
  const h = await start();
  try {
    const set = await h.call('PUT', '/members/1/squadron', tokens.lead, { squadron_id: 102 });
    assert.deepEqual(set.body, { id: '1', squadron_id: '102', squadron: '102' });
    assert.equal((await member(h, '1')).squadronOverride, '102');
    const cleared = await h.call('PUT', '/members/1/squadron', tokens.admin, { squadron_id: '' });
    assert.deepEqual(cleared.body, { id: '1', squadron_id: null, squadron: '101' });
  } finally { h.stop(); }
});

test('role: set and cleared; an unknown label is 400', async () => {
  const h = await start();
  try {
    const labels = (await h.call('GET', '/role-labels', tokens.admin)).body;
    assert.deepEqual((await h.call('PUT', '/members/1/role', tokens.admin, { role: 'Admin' })).body, { id: '1', role_override: 'Admin', role: 'Admin' });
    const bad = await h.call('PUT', '/members/1/role', tokens.admin, { role: 'King' });
    assert.deepEqual([bad.status, bad.body.error], [400, 'Invalid role label. Must be one of: ' + labels.join(', ')]);
    assert.deepEqual((await h.call('PUT', '/members/1/role', tokens.admin, {})).body, { id: '1', role_override: null, role: 'Pilot' });
  } finally { h.stop(); }
});

test('an unknown member is 404 in every change', async () => {
  const h = await start();
  try {
    const changes = [
      ['PUT', '/squadron', {}], ['PUT', '/role', { role: 'King' }], ['PUT', '/casdoor-link', { sub: 'nobody' }],
      ['POST', '/vacation', { from: 'x' }], ['PUT', '/vacation/v1', {}], ['DELETE', '/vacation/v1'],
    ];
    for (const [method, path, body] of changes) {
      const r = await h.call(method, '/members/9' + path, tokens.admin, body);
      assert.deepEqual([path, r.status, r.body.error], [path, 404, 'Member not found']);
    }
  } finally { h.stop(); }
});

test('account link: set, refused for an unknown or taken account, cleared', async () => {
  const h = await start();
  try {
    const link = (id, sub) => h.call('PUT', '/members/' + id + '/casdoor-link', tokens.admin, { sub });
    assert.deepEqual((await link('1', ' u-x ')).body, {
      id: '1', casdoor_sub: 'u-x', linkedPilot: { sub: 'u-x', name: 'X', callsign: 'XRAY', manual: true },
    });
    assert.equal((await member(h, '1')).linkedPilot.manual, true);
    const taken = await link('2', 'u-x');
    assert.deepEqual([taken.status, taken.body.error], [409, 'That Casdoor account is already linked to GHOST']);
    const unknown = await link('2', 'nobody');
    assert.deepEqual([unknown.status, unknown.body.error], [400, 'Unknown Casdoor account — ask them to log in to the site at least once first']);
    assert.equal((await link('1', 'u-x')).status, 200);
    assert.deepEqual((await link('1', '')).body, { id: '1', casdoor_sub: null, linkedPilot: null });
  } finally { h.stop(); }
});

test('vacations: add, change one end, delete', async () => {
  const h = await start();
  try {
    const now = Date.now();
    const added = (await h.call('POST', '/members/1/vacation', tokens.admin, {})).body;
    const [v] = added.vacations;
    assert.equal(v.id, added.id);
    assert.ok(Math.abs(Date.parse(v.from) - now) < 5000);
    assert.ok(Math.abs(Date.parse(v.until) - now - 7 * 86400000) < 5000);
    assert.equal((await member(h, '1')).status, 'ON_VACATION');

    const until = new Date(now + 86400000).toISOString();
    const changed = (await h.call('PUT', '/members/1/vacation/' + v.id, tokens.admin, { until })).body;
    assert.deepEqual(changed, { id: v.id, vacations: [{ ...v, until }] });
    assert.deepEqual((await h.call('DELETE', '/members/1/vacation/' + v.id, tokens.admin)).body, { id: v.id, vacations: [] });
    assert.deepEqual((await member(h, '2')).vacations, [VACATION]);
  } finally { h.stop(); }
});

test('a vacation that ends before it starts is 400, an unknown one 404', async () => {
  const h = await start();
  try {
    const add = await h.call('POST', '/members/1/vacation', tokens.admin, { from: VACATION.until, until: VACATION.from });
    const change = await h.call('PUT', '/members/2/vacation/v1', tokens.admin, { until: '2019-01-01T00:00:00Z' });
    for (const r of [add, change]) assert.deepEqual([r.status, r.body.error], [400, '"Until" must be after "from"']);
    for (const [method, path] of [['PUT', '2/vacation/zz'], ['DELETE', '2/vacation/zz'], ['DELETE', '1/vacation/v1']]) {
      const r = await h.call(method, '/members/' + path, tokens.admin, method === 'PUT' ? {} : undefined);
      assert.deepEqual([r.status, r.body.error], [404, 'Vacation entry not found']);
    }
    assert.deepEqual((await member(h, '2')).vacations, [VACATION]);
  } finally { h.stop(); }
});

test('a pilot\'s squadron comes from their member entry', async () => {
  const h = await start({ 'members.json': { ...MEMBERS, 1: { ...MEMBERS[1], casdoorSub: 'u-member' } } });
  try {
    assert.deepEqual((await h.call('GET', '/my-squadron', tokens.member)).body, { squadron: '101' });
    assert.deepEqual((await h.call('GET', '/my-squadron', tokens.member2)).body, { squadron: null });
    const all = (await h.call('GET', '/skill-pilots-squadrons', tokens.admin)).body;
    assert.deepEqual([all['u-member'], all['u-andy'], all['u-x']], ['101', null, null]);
  } finally { h.stop(); }
});

test('a forced refresh answers how many members are known', async () => {
  const h = await start({}, DISCORD_ENV);
  try {
    fakeDiscord(h, { roles: [], members: [guildMember('7', 'New')] });
    assert.deepEqual((await h.call('POST', '/members/refresh', tokens.admin)).body, { ok: true, count: 3 });
  } finally { h.stop(); }
});

test('what an admin sets while a refresh waits for Discord stays', async () => {
  const h = await start({}, DISCORD_ENV);
  try {
    const discord = fakeDiscord(h, { roles: [], members: [guildMember('1', 'GHOST'), guildMember('2', 'ANVIL')] });
    const release = discord.hold();
    const refresh = h.call('POST', '/members/refresh', tokens.admin);
    await until(() => discord.calls.length === 2, 'the question for the members');
    await h.call('PUT', '/members/1/squadron', tokens.admin, { squadron_id: '102' });
    const added = await h.call('POST', '/members/1/vacation', tokens.admin, {});
    release();
    assert.equal((await refresh).status, 200);
    const ghost = await member(h, '1');
    assert.deepEqual([ghost.squadron, ghost.vacations, ghost.username], ['102', added.body.vacations, 'user1']);
  } finally { h.stop(); }
});

test('a member list that cannot be saved is a failed refresh', async () => {
  const h = await start({}, DISCORD_ENV);
  try {
    fakeDiscord(h, { roles: [], members: [] });
    h.req('json-file').saveJSON = () => { throw new Error('disk full'); };
    const r = await h.call('POST', '/members/refresh', tokens.admin);
    assert.deepEqual([r.status, r.body.error], [502, 'Discord refresh failed: disk full']);
  } finally { h.stop(); }
});
