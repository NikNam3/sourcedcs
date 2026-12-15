'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, tokens, until } = require('./helpers/boot');

const FORM = { callsign: ' VIPER ', discordHandle: 'viper#1', age: '20-30', timezone: 'UTC', subSquadron: '101', modules: 'F-16C' };
const CHANNEL = { DISCORD_BOT_TOKEN: 't', APPLY_CHANNEL_ID: 'c1' };
const start = (env) => boot({ routers: ['applications'], env });
const listed = async (h) => (await h.call('GET', '/applications', tokens.admin)).body;

test('without a Discord channel an application is kept for the admins', async () => {
  const h = await start();
  try {
    const r = await h.call('POST', '/apply', null, FORM);
    assert.equal(r.status, 201);
    assert.equal(r.body.ok, true);
    const [a] = await listed(h);
    assert.deepEqual([a.callsign, a.modules, a.experience, a.status], ['VIPER', 'F-16C', '', 'pending']);
    assert.equal((await h.call('GET', '/applications', tokens.member)).status, 403);
  } finally { h.stop(); }
});

test('a missing field or a callsign of 33 characters is 400', async () => {
  const h = await start();
  try {
    assert.equal((await h.call('POST', '/apply', null, { ...FORM, timezone: '' })).body.error, 'Required fields are missing');
    const long = await h.call('POST', '/apply', null, { ...FORM, callsign: 'x'.repeat(33) });
    assert.deepEqual([long.status, long.body.error], [400, 'Invalid callsign']);
    assert.deepEqual(await listed(h), []);
  } finally { h.stop(); }
});

test('an application posted to Discord is not kept', async () => {
  const h = await start(CHANNEL);
  try {
    const posts = [];
    h.req('discord-client').discordPost = async (path, body) => { posts.push([path, body]); return {}; };
    assert.equal((await h.call('POST', '/apply', null, FORM)).status, 201);
    await until(() => posts.length, 'the Discord post');
    assert.equal(posts[0][0], '/channels/c1/messages');
    assert.deepEqual(await listed(h), []);
  } finally { h.stop(); }
});

test('an application Discord did not take is kept', async () => {
  const h = await start(CHANNEL);
  try {
    h.req('discord-client').discordPost = async () => { throw new Error('Discord API 500'); };
    assert.equal((await h.call('POST', '/apply', null, FORM)).status, 201);
    const list = await until(async () => { const l = await listed(h); return l.length && l; }, 'the kept application');
    assert.equal(list[0].callsign, 'VIPER');
  } finally { h.stop(); }
});
