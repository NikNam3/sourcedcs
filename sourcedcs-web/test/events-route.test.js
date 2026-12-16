'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, tokens } = require('./helpers/boot');

const EVENTS = [
  { id: 3, name: 'Old Op', type: 'campaign', status: 'complete', date: '2026-01-01T18:00:00Z', slots: 4 },
  { id: 7, name: 'Red Flag', type: 'training', status: 'planned', date: '2026-02-01T18:00:00Z', slots: 8 },
];
const NEW = { name: ' Blue Flag ', type: 'training', date: '2026-03-01T18:00:00Z', airframes: 'F-16C' };
const DISCORD = { DISCORD_BOT_TOKEN: 't', DISCORD_GUILD_ID: 'g' };

const start = (files, env) => boot({ routers: ['events'], files: files || { 'events.json': EVENTS }, env });

/* Replaces Discord's answer for /scheduled-events; an Error makes the request fail. */
function discordAnswers(h, answer) {
  h.req('auth').rawRequest = async () => {
    if (answer instanceof Error) throw answer;
    return { statusCode: 200, headers: {}, raw: JSON.stringify(answer) };
  };
}
const discordEvent = (id, status, over) => ({
  id, status, name: 'Op ' + id, scheduled_start_time: '2026-04-01T18:00:00Z', description: 'd', entity_metadata: { location: 'Syria' }, ...over,
});

test('the list is public', async () => {
  const h = await start();
  try {
    const r = await h.call('GET', '/events');
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, EVENTS);
  } finally { h.stop(); }
});

test('create: an admin gets 201 with the next id and the defaults', async () => {
  const h = await start();
  try {
    const r = await h.call('POST', '/events', tokens.admin, NEW);
    assert.equal(r.status, 201);
    assert.deepEqual(r.body, {
      id: 8, name: 'Blue Flag', type: 'training', status: 'planned', date: NEW.date, map: '', airframes: ['F-16C'],
      description: '', slots: 0, filledSlots: 0,
    });
    assert.equal((await h.call('GET', '/events')).body.length, 3);
  } finally { h.stop(); }
});

test('create: 400 without a date, 401 without a login, 403 for a member', async () => {
  const h = await start();
  try {
    const bad = await h.call('POST', '/events', tokens.admin, { name: 'x', type: 'y' });
    assert.deepEqual([bad.status, bad.body.error], [400, 'name, type and date are required']);
    assert.equal((await h.call('POST', '/events', null, NEW)).status, 401);
    assert.equal((await h.call('POST', '/events', tokens.member, NEW)).status, 403);
  } finally { h.stop(); }
});

test('update merges the body and keeps the id', async () => {
  const h = await start();
  try {
    const r = await h.call('PUT', '/events/7', tokens.admin, { id: 99, name: 'Green Flag' });
    assert.deepEqual(r.body, { ...EVENTS[1], name: 'Green Flag' });
    assert.deepEqual((await h.call('GET', '/events')).body[1], r.body);
  } finally { h.stop(); }
});

test('an unknown event is 404 on update and delete', async () => {
  const h = await start();
  try {
    for (const method of ['PUT', 'DELETE']) {
      const r = await h.call(method, '/events/99', tokens.admin, {});
      assert.deepEqual([r.status, r.body.error], [404, 'Event not found']);
    }
  } finally { h.stop(); }
});

test('a deleted event\'s id is not given again', async () => {
  const h = await start();
  try {
    const first = await h.call('POST', '/events', tokens.admin, NEW);
    assert.deepEqual((await h.call('DELETE', '/events/' + first.body.id, tokens.admin)).body, { ok: true });
    const second = await h.call('POST', '/events', tokens.admin, NEW);
    assert.equal(second.body.id, first.body.id + 1);
  } finally { h.stop(); }
});

test('sync: Discord\'s events are added once, with their status', async () => {
  const h = await start({}, DISCORD);
  try {
    discordAnswers(h, [1, 2, 3, 4].map(s => discordEvent('e' + s, s)));
    const r = await h.call('POST', '/events/sync', tokens.admin);
    assert.deepEqual(r.body, { ok: true, message: 'Discord events synced.', count: 4 });
    const list = (await h.call('GET', '/events')).body;
    assert.deepEqual(list.map(e => e.status), ['planned', 'active', 'complete', 'cancelled']);
    assert.deepEqual(list[0], {
      id: 1, discordEventId: 'discord-e1', name: 'Op e1', type: 'campaign', status: 'planned', date: '2026-04-01T18:00:00Z',
      map: 'Syria', airframes: [], description: 'd', slots: 0, filledSlots: 0,
    });
    assert.equal((await h.call('POST', '/events/sync', tokens.admin)).body.count, 4);
  } finally { h.stop(); }
});

test('sync: a renamed event is updated and keeps what an admin set', async () => {
  const h = await start({}, DISCORD);
  try {
    discordAnswers(h, [discordEvent('e1', 1)]);
    await h.call('POST', '/events/sync', tokens.admin);
    await h.call('PUT', '/events/1', tokens.admin, { slots: 12 });
    discordAnswers(h, [discordEvent('e1', 1, { name: 'New name', description: '' })]);
    await h.call('POST', '/events/sync', tokens.admin);
    const [ev] = (await h.call('GET', '/events')).body;
    assert.deepEqual([ev.name, ev.slots, ev.description], ['New name', 12, 'd']);
  } finally { h.stop(); }
});

test('sync: a Discord error leaves the list and still answers 200', async () => {
  const h = await start({ 'events.json': EVENTS }, DISCORD);
  try {
    discordAnswers(h, new Error('no route to host'));
    assert.equal((await h.call('POST', '/events/sync', tokens.admin)).body.count, 2);
    assert.deepEqual((await h.call('GET', '/events')).body, EVENTS);
  } finally { h.stop(); }
});

test('the highest id is not given again when it was deleted before the first new event', async () => {
  const h = await boot({ routers: ['events'], files: { 'events.json': [{ id: 3, name: 'A' }, { id: 7, name: 'B' }] } });
  try {
    assert.equal((await h.call('DELETE', '/events/7', tokens.admin)).status, 200);
    const r = await h.call('POST', '/events', tokens.admin, NEW);
    assert.deepEqual([r.status, r.body.id], [201, 8]);
  } finally { h.stop(); }
});
