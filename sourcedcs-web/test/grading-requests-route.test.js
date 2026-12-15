'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, tokens, until } = require('./helpers/boot');

const DISCORD = { DISCORD_BOT_TOKEN: 't', GRADING_CHANNEL_ID: 'c1' };
const BODY = { module_id: 'bfm', module_title: 'BFM' };
const start = (env) => boot({ routers: ['grading-requests'], env });

test('a pilot files a request, and has only one at a time', async () => {
  const h = await start();
  try {
    const r = await h.call('POST', '/grading-requests', tokens.member, BODY);
    assert.equal(r.status, 201);
    assert.ok(!isNaN(Date.parse(r.body.requested_at)));
    assert.deepEqual({ ...r.body, requested_at: null }, {
      id: 1, pilot_id: 'u-member', pilot_name: 'Member', pilot_callsign: 'Member', module_id: 'bfm', module_title: 'BFM',
      requested_at: null, status: 'open', claimed_by: null, claimed_by_name: null, discord_message_id: null,
    });
    const again = await h.call('POST', '/grading-requests', tokens.member, BODY);
    assert.deepEqual([again.status, again.body.error], [409, 'You already have an open grading request (id 1)']);
  } finally { h.stop(); }
});

test('two requests sent at once by one pilot give one request', async () => {
  const h = await start();
  try {
    const both = await Promise.all([1, 2].map(() => h.call('POST', '/grading-requests', tokens.member, BODY)));
    assert.deepEqual(both.map(r => r.status).sort(), [201, 409]);
  } finally { h.stop(); }
});

test('an admin sees every request, a member only their own', async () => {
  const h = await start();
  try {
    await h.call('POST', '/grading-requests', tokens.member, BODY);
    await h.call('POST', '/grading-requests', tokens.member2, {});
    const ids = async (token) => (await h.call('GET', '/grading-requests', token)).body.map(r => r.id);
    assert.deepEqual([await ids(tokens.admin), await ids(tokens.member2)], [[1, 2], [2]]);
  } finally { h.stop(); }
});

test('claim and unclaim', async () => {
  const h = await start();
  try {
    await h.call('POST', '/grading-requests', tokens.member, BODY);
    const open = await h.call('PUT', '/grading-requests/1/unclaim', tokens.admin);
    assert.deepEqual([open.status, open.body.error], [400, 'Request is not currently claimed']);
    const claimed = await h.call('PUT', '/grading-requests/1/claim', tokens.admin);
    assert.deepEqual([claimed.body.status, claimed.body.claimed_by, claimed.body.claimed_by_name], ['claimed', 'u-admin', 'Admin Name']);
    const other = await h.call('PUT', '/grading-requests/1/unclaim', tokens.lead);
    assert.deepEqual([other.status, other.body.error], [403, 'Only the person who claimed this request can unclaim it']);
    const back = await h.call('PUT', '/grading-requests/1/unclaim', tokens.admin);
    assert.deepEqual([back.body.status, back.body.claimed_by, back.body.claimed_by_name], ['open', null, null]);
    assert.equal((await h.call('PUT', '/grading-requests/1/claim', tokens.member)).status, 403);
  } finally { h.stop(); }
});

test('an unknown request is 404 everywhere', async () => {
  const h = await start();
  try {
    for (const [method, path] of [['PUT', '9/claim'], ['PUT', '9/unclaim'], ['DELETE', '9']]) {
      const r = await h.call(method, '/grading-requests/' + path, tokens.admin);
      assert.deepEqual([r.status, r.body.error], [404, 'Grading request not found']);
    }
  } finally { h.stop(); }
});

test('a member deletes only their own request, an admin any', async () => {
  const h = await start();
  try {
    await h.call('POST', '/grading-requests', tokens.member, BODY);
    const r = await h.call('DELETE', '/grading-requests/1', tokens.member2);
    assert.deepEqual([r.status, r.body.error], [403, 'You can only delete your own grading requests']);
    assert.deepEqual((await h.call('DELETE', '/grading-requests/1', tokens.member)).body, { ok: true });
    await h.call('POST', '/grading-requests', tokens.member, BODY);
    assert.deepEqual((await h.call('DELETE', '/grading-requests/2', tokens.admin)).body, { ok: true });
  } finally { h.stop(); }
});

test('the Discord message: its id is in the answer and stored, claiming edits it, deleting deletes it', async () => {
  const h = await start(DISCORD);
  try {
    const seen = [];
    const dc = h.req('discord-client');
    dc.discordPost = async (path) => { seen.push(['post', path]); return { id: 'm1' }; };
    dc.discordPatch = async (path, body) => { seen.push(['patch', path, body.embeds[0].fields[2].value]); };
    dc.discordDelete = async (path) => { seen.push(['delete', path]); };
    assert.equal((await h.call('POST', '/grading-requests', tokens.member, BODY)).body.discord_message_id, 'm1');
    assert.equal((await h.call('GET', '/grading-requests', tokens.member)).body[0].discord_message_id, 'm1');
    await h.call('PUT', '/grading-requests/1/claim', tokens.admin);
    await h.call('DELETE', '/grading-requests/1', tokens.member);
    await until(() => seen.length === 3, 'the Discord calls');
    assert.deepEqual(seen, [
      ['post', '/channels/c1/messages'],
      ['patch', '/channels/c1/messages/m1', '✅  Claimed by **Admin Name**'],
      ['delete', '/channels/c1/messages/m1'],
    ]);
  } finally { h.stop(); }
});

test('a failed Discord post still files the request', async () => {
  const h = await start(DISCORD);
  try {
    h.req('discord-client').discordPost = async () => { throw new Error('Discord API 500'); };
    const r = await h.call('POST', '/grading-requests', tokens.member, BODY);
    assert.deepEqual([r.status, r.body.discord_message_id], [201, null]);
  } finally { h.stop(); }
});
