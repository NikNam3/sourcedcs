'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, tokens } = require('./helpers/boot');
const { DISCORD_ENV, fakeDiscord, guildMember } = require('./helpers/fake-discord');

const MAPPING = { Vipers: { squadron: '101' }, Lead: { role: 'Flight Lead' }, Both: { squadron: '102', role: 'Pilot' } };
const GUILD = {
  roles: [{ id: 'r1', name: 'Vipers' }, { id: 'r2', name: 'Lead' }, { id: 'r3', name: 'Other' }],
  members: [
    guildMember('1', '(101st) John "GHOST"', ['r1', 'r2']),
    guildMember('2', null, ['r3']),
    guildMember('9', 'Bot', ['r1'], { bot: true }),
  ],
};
const start = (files, env) => boot({ routers: ['roster', 'members'], files, env });
const rosterOf = async (h) => (await h.call('GET', '/roster')).body;

test('the roster shows active members with a mapping match or an override', async () => {
  const h = await start({ 'members.json': {
    1: { id: '1', callsign: 'GHOST', autoRole: 'Pilot', autoSquadron: '101', matched: true, active: true },
    2: { id: '2', callsign: 'OLD', role: 'Flight Lead', matched: true },
    3: { id: '3', callsign: 'GONE', matched: true, active: false },
    4: { id: '4', callsign: 'NOBODY', matched: false, active: true },
    5: { id: '5', callsign: 'OVER', matched: false, active: true, autoRole: 'Pilot', autoSquadron: '101', squadronOverride: '102', roleOverride: 'Admin' },
  } });
  try {
    assert.deepEqual(await rosterOf(h), [
      { id: '1', callsign: 'GHOST', role: 'Pilot', squadron: '101' },
      { id: '2', callsign: 'OLD', role: 'Flight Lead', squadron: '' },
      { id: '5', callsign: 'OVER', role: 'Admin', squadron: '102' },
    ]);
  } finally { h.stop(); }
});

test('the role mapping: read and replaced by an admin, without its comment', async () => {
  const h = await start({ 'discord-roles.json': MAPPING });
  try {
    assert.deepEqual((await h.call('GET', '/discord-roles', tokens.admin)).body, MAPPING);
    const next = await h.call('PUT', '/discord-roles', tokens.admin, { _comment: 'x', ' Eagles ': { squadron: ' 103 ', other: 1 } });
    assert.deepEqual(next.body, { Eagles: { squadron: '103' } });
    assert.deepEqual((await h.call('GET', '/discord-roles', tokens.admin)).body, next.body);
    assert.equal((await h.call('GET', '/discord-roles', tokens.lead)).status, 403);
  } finally { h.stop(); }
});

test('a mapping that names nothing is 400', async () => {
  const h = await start({});
  try {
    const put = async (body) => { const r = await h.call('PUT', '/discord-roles', tokens.admin, body); return [r.status, r.body.error]; };
    assert.deepEqual(await put({ A: { squadron: ' ' } }), [400, 'Each mapping must have at least one of "squadron" or "role" fields']);
    assert.deepEqual(await put({ A: 'x' }), [400, 'Each mapping value must be an object with "squadron" and/or "role" fields']);
    assert.deepEqual(await put({ ' ': { role: 'x' } }), [400, 'Role name must not be empty or whitespace']);
    assert.deepEqual(await put([]), [400, 'Request body must be a JSON object']);
  } finally { h.stop(); }
});

test('a refresh reads squadron and role out of the Discord roles, and skips bots', async () => {
  const h = await start({ 'discord-roles.json': MAPPING }, DISCORD_ENV);
  try {
    fakeDiscord(h, GUILD);
    assert.deepEqual((await h.call('POST', '/roster/refresh', tokens.admin)).body, { ok: true, message: 'Roster refreshed from Discord.' });
    assert.deepEqual(await rosterOf(h), [{ id: '1', callsign: 'GHOST', role: 'Flight Lead', squadron: '101' }]);
    const all = (await h.call('GET', '/members', tokens.admin)).body;
    assert.deepEqual(all.map(m => [m.id, m.username, m.globalName, m.callsign, m.active]), [
      ['1', 'user1', 'Global1', 'GHOST', true], ['2', 'user2', 'Global2', 'Global2', true],
    ]);
    assert.ok(!isNaN(Date.parse(all[0].lastSeen)));
  } finally { h.stop(); }
});

test('someone who left is off the roster, and keeps their squadron for when they are back', async () => {
  const h = await start({ 'discord-roles.json': MAPPING }, DISCORD_ENV);
  try {
    const discord = fakeDiscord(h, GUILD);
    await h.call('POST', '/roster/refresh', tokens.admin);
    await h.call('PUT', '/members/1/squadron', tokens.admin, { squadron_id: '102' });
    discord.guild = { ...GUILD, members: [GUILD.members[1]] };
    await h.call('POST', '/roster/refresh', tokens.admin);
    assert.deepEqual(await rosterOf(h), []);
    discord.guild = GUILD;
    await h.call('POST', '/roster/refresh', tokens.admin);
    assert.deepEqual((await rosterOf(h)).map(m => m.squadron), ['102']);
  } finally { h.stop(); }
});

test('Discord is asked once per cache time, and again after a new mapping', async () => {
  const h = await start({ 'discord-roles.json': MAPPING }, DISCORD_ENV);
  try {
    const { calls } = fakeDiscord(h, GUILD);
    await rosterOf(h);
    await rosterOf(h);
    assert.equal(calls.length, 2);
    await h.call('PUT', '/discord-roles', tokens.admin, { Other: { squadron: '103' } });
    assert.deepEqual((await rosterOf(h)).map(m => [m.id, m.squadron]), [['2', '103']]);
    assert.equal(calls.length, 4);
  } finally { h.stop(); }
});

test('a Discord error is 502 on a refresh, and the roster stays as it was', async () => {
  const members = { 1: { id: '1', callsign: 'GHOST', matched: true, active: true } };
  const h = await start({ 'members.json': members }, DISCORD_ENV);
  try {
    fakeDiscord(h, GUILD).fail = true;
    for (const path of ['/roster/refresh', '/members/refresh']) {
      const r = await h.call('POST', path, tokens.admin);
      assert.deepEqual([r.status, r.body.error], [502, 'Discord refresh failed: Discord API 500: down']);
    }
    assert.deepEqual((await rosterOf(h)).map(m => m.id), ['1']);
  } finally { h.stop(); }
});
