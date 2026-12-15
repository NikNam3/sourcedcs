'use strict';
/* Controller positions and their bookings, and the legacy ranges. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { boot, tokens, until } = require('./helpers/boot');

const at = (hour) => '2026-01-01T' + String(hour).padStart(2, '0') + ':00:00.000Z';
const TWR = { id: 'twr', name: 'Tower', frequency: '118.1' };
const GCI = { id: 'gci', name: 'GCI', frequency: '265.5' };
const R1 = { id: 'r1', name: 'R1', frequency: '251', minAltitude: 1000, maxAltitude: 20000 };
const booking = (id, from, to, over) => ({
  id, resourceType: 'controller', resourceId: 'twr', startTime: at(from), endTime: at(to),
  bookedBy: { sub: 'u-member', name: 'Member' }, createdAt: at(0), ...over,
});
const onRange = (id, altitude) => booking(id, 1, 3, { resourceType: 'range', resourceId: 'r1', altitude });
const slot = (over) => ({ resourceType: 'controller', resourceId: 'twr', startTime: at(1), endTime: at(3), ...over });

const start = ({ ranges = [], bookings = [], env } = {}) => boot({
  routers: ['bookings'], env,
  files: { 'booking-resources.json': { ranges, controllers: [TWR, GCI], notifyChannelId: '77' }, 'bookings.json': bookings },
});
const listed = async (h) => (await h.call('GET', '/bookings', tokens.member)).body.bookings;
const statusAndError = (r) => [r.status, r.body.error];

/* ── Positions ── */

test('positions: members read them, only a booking admin sees and sets the channel', async () => {
  const h = await start();
  try {
    assert.deepEqual((await h.call('GET', '/booking-resources', tokens.member)).body, { ranges: [], controllers: [TWR, GCI] });
    assert.deepEqual((await h.call('PUT', '/booking-resources/config', tokens.admin, { notifyChannelId: '<#8 8>' })).body, { notifyChannelId: '88' });
    assert.equal((await h.call('GET', '/booking-resources', tokens.admin)).body.notifyChannelId, '88');
    assert.equal((await h.call('PUT', '/booking-resources/config', tokens.member, {})).status, 403);
    assert.equal((await h.call('GET', '/booking-resources')).status, 401);
  } finally { h.stop(); }
});

test('positions: created, a used id 409, a missing field 400, changed, unknown 404', async () => {
  const h = await start();
  const url = '/booking-resources/controllers';
  try {
    const made = await h.call('POST', url, tokens.admin, { id: ' app ', name: 'Approach', frequency: 120.5, other: 1 });
    assert.deepEqual([made.status, made.body], [201, { id: 'app', name: 'Approach', frequency: '120.5' }]);
    assert.deepEqual(statusAndError(await h.call('POST', url, tokens.admin, TWR)), [409, 'Controller position ID already exists']);
    assert.deepEqual(statusAndError(await h.call('POST', url, tokens.admin, { id: 'x', name: 'X' })), [400, 'id, name and frequency are required']);
    assert.equal((await h.call('POST', url, tokens.member, { id: 'x', name: 'X', frequency: '1' })).status, 403);
    assert.deepEqual((await h.call('PUT', url + '/app', tokens.admin, { name: 'APP' })).body, { id: 'app', name: 'APP', frequency: '120.5' });
    assert.deepEqual((await h.call('GET', '/booking-resources', tokens.member)).body.controllers.map(c => c.name), ['Tower', 'GCI', 'APP']);
    for (const method of ['PUT', 'DELETE']) {
      assert.deepEqual(statusAndError(await h.call(method, url + '/nope', tokens.admin, {})), [404, 'Controller position not found']);
    }
  } finally { h.stop(); }
});

test('a deleted position takes its own bookings with it', async () => {
  const h = await start({ bookings: [booking(1, 1, 2), booking(2, 1, 2, { resourceId: 'gci' })] });
  try {
    assert.deepEqual((await h.call('DELETE', '/booking-resources/controllers/twr', tokens.admin)).body, { ok: true });
    assert.deepEqual((await listed(h)).map(b => b.id), [2]);
    assert.deepEqual((await h.call('GET', '/booking-resources', tokens.member)).body.controllers, [GCI]);
  } finally { h.stop(); }
});

/* ── Booking a position ── */

test('a booking is answered with its id and booker, and listed', async () => {
  const h = await start({ bookings: [booking(4, 5, 6)] });
  try {
    const r = await h.call('POST', '/bookings', tokens.member2, slot());
    assert.equal(r.status, 201);
    assert.deepEqual({ ...r.body, createdAt: null }, {
      id: 5, ...slot(), bookedBy: { sub: 'u-member2', name: 'Member Two' }, createdAt: null,
    });
    assert.deepEqual((await listed(h)).map(b => b.id), [5, 4]);
  } finally { h.stop(); }
});

test('refused: an unknown position whatever the times, then bad times, then an overlap', async () => {
  const h = await start({ bookings: [booking(1, 2, 4)] });
  try {
    const book = async (over) => { const r = await h.call('POST', '/bookings', tokens.member, slot(over)); return r.status === 201 ? 201 : statusAndError(r); };
    const badTimes = [400, 'startTime/endTime must be valid, with endTime after startTime'];
    assert.deepEqual(await book({ resourceId: 'nope', startTime: 'x' }), [404, 'Resource not found']);
    assert.deepEqual(await book({ endTime: at(1) }), badTimes);
    assert.deepEqual(await book({ startTime: undefined }), badTimes);
    assert.deepEqual(await book(), [409, 'Controller position already booked for an overlapping time window']);
    assert.equal(await book({ resourceId: 'gci' }), 201);
    assert.equal(await book({ startTime: at(1), endTime: at(2) }), 201);
    assert.deepEqual(await book({ resourceType: 'other' }), [400, 'resourceType must be "airspace" or "controller"']);
  } finally { h.stop(); }
});

test('a booking is changed by its owner or a booking admin, under the same rules', async () => {
  const h = await start({ bookings: [booking(1, 1, 2), booking(2, 4, 6)] });
  try {
    const put = (token, body, id = 1) => h.call('PUT', '/bookings/' + id, token, body);
    assert.deepEqual(statusAndError(await put(tokens.member2, {})), [403, 'You can only edit your own bookings']);
    assert.deepEqual((await put(tokens.member, { endTime: at(3) })).body, booking(1, 1, 3));
    assert.deepEqual((await put(tokens.admin, { startTime: at(2) })).body, booking(1, 2, 3));
    assert.deepEqual(statusAndError(await put(tokens.member, { endTime: at(1) })), [400, 'startTime/endTime must be valid, with endTime after startTime']);
    assert.deepEqual(statusAndError(await put(tokens.member, { endTime: at(5) })), [409, 'Controller position already booked for an overlapping time window']);
    assert.deepEqual(statusAndError(await put(tokens.member, {}, 9)), [404, 'Booking not found']);
    assert.deepEqual((await listed(h)).map(b => b.endTime), [at(3), at(6)]);
  } finally { h.stop(); }
});

test('a booking of a position that is gone cannot be moved, only cancelled', async () => {
  const h = await start({ bookings: [booking(1, 1, 2, { resourceId: 'old' })] });
  try {
    assert.deepEqual(statusAndError(await h.call('PUT', '/bookings/1', tokens.member, {})), [404, 'Resource no longer exists']);
    assert.deepEqual((await h.call('DELETE', '/bookings/1', tokens.member)).body, { ok: true });
  } finally { h.stop(); }
});

test('a booking is cancelled by its owner or a booking admin', async () => {
  const h = await start({ bookings: [booking(1, 1, 2), booking(2, 3, 4)] });
  try {
    assert.deepEqual(statusAndError(await h.call('DELETE', '/bookings/1', tokens.member2)), [403, 'You can only cancel your own bookings']);
    assert.equal((await h.call('DELETE', '/bookings/1', tokens.member)).status, 200);
    assert.equal((await h.call('DELETE', '/bookings/2', tokens.admin)).status, 200);
    assert.deepEqual(statusAndError(await h.call('DELETE', '/bookings/2', tokens.admin)), [404, 'Booking not found']);
    assert.deepEqual(await listed(h), []);
  } finally { h.stop(); }
});

test('booking and cancelling are posted to the channel with the position\'s name', async () => {
  const h = await start({ env: { DISCORD_BOT_TOKEN: 't' } });
  try {
    const posts = [];
    h.req('discord-client').discordPost = async (url, body) => { posts.push([url, body]); };
    await h.call('POST', '/bookings', tokens.member, slot());
    await h.call('DELETE', '/bookings/1', tokens.member);
    await until(() => posts.length === 2, 'the two notices');
    const [[url, booked], [, cancelled]] = posts;
    assert.equal(url, '/channels/77/messages');
    assert.deepEqual(booked.embeds[0].fields.map(f => f.value), ['Tower', '118.1', at(1) + ' → ' + at(3), 'Member']);
    assert.equal(cancelled.content, '🗑️ Booking cancelled — Tower (' + at(1) + ' → ' + at(3) + ') by Member');
  } finally { h.stop(); }
});

/* ── Legacy ranges ── */

test('ranges: none is made, the existing ones change until the last is deleted', async () => {
  const h = await start({ ranges: [R1], bookings: [onRange(1, 5000), booking(2, 1, 2)] });
  const url = '/booking-resources/ranges';
  const GONE = [410, 'Legacy ranges are retired: book registry airspaces instead'];
  try {
    assert.deepEqual(statusAndError(await h.call('POST', url, tokens.admin, R1)), GONE);
    assert.deepEqual((await h.call('PUT', url + '/r1', tokens.admin, { name: 'New', maxAltitude: '9000' })).body, { ...R1, name: 'New', maxAltitude: 9000 });
    assert.deepEqual(statusAndError(await h.call('PUT', url + '/r1', tokens.admin, { minAltitude: 9000 })), [400, 'minAltitude must be a number less than maxAltitude']);
    assert.deepEqual(statusAndError(await h.call('PUT', url + '/zz', tokens.admin, {})), [404, 'Range not found']);
    assert.deepEqual(statusAndError(await h.call('DELETE', url + '/zz', tokens.admin)), [404, 'Range not found']);
    assert.deepEqual((await h.call('DELETE', url + '/r1', tokens.admin)).body, { ok: true });
    assert.deepEqual((await listed(h)).map(b => b.id), [2]);
    for (const method of ['PUT', 'DELETE']) assert.deepEqual(statusAndError(await h.call(method, url + '/r1', tokens.admin, {})), GONE);
  } finally { h.stop(); }
});

test('a range booking keeps its altitude band and 999 ft to the others', async () => {
  const h = await start({ ranges: [R1], bookings: [onRange(1, 5000), onRange(2, 8000)] });
  try {
    const move = (altitude) => h.call('PUT', '/bookings/1', tokens.member, { altitude });
    assert.deepEqual(statusAndError(await move(500)), [400, 'altitude must be between 1000 and 20000']);
    assert.deepEqual(statusAndError(await move(7500)), [409, 'Range already booked at 8000ft in an overlapping time window — choose an altitude at least 999ft away']);
    assert.equal((await move('7001')).body.altitude, 7001);
    assert.deepEqual(statusAndError(await h.call('POST', '/bookings', tokens.member, slot({ resourceType: 'range', resourceId: 'r1' }))),
      [409, 'legacy ranges are read-only history: book a registry airspace']);
  } finally { h.stop(); }
});

test('an old airspace entry is not listed or found, and stays in the file', async () => {
  const old = booking(7, 1, 2, { resourceType: 'airspace', airspaceRef: { theater: 'Syria', airspaceId: 'X' }, altitude: 8000 });
  const h = await start({ bookings: [old] });
  try {
    assert.deepEqual(await listed(h), []);
    assert.equal((await h.call('DELETE', '/bookings/7', tokens.admin)).status, 404);
    assert.equal((await h.call('POST', '/bookings', tokens.member, slot())).body.id, 8);
    const stored = JSON.parse(fs.readFileSync(path.join(process.env.DATA_DIR, 'bookings.json'), 'utf8'));
    assert.deepEqual(stored.map(b => b.id), [7, 8]);
    assert.deepEqual(stored[0], old);
  } finally { h.stop(); }
});

/* ── What the data module adds ── */

test('two bookings of one position at the same moment: one is refused', async () => {
  const h = await start();
  try {
    const both = await Promise.all([1, 2].map(() => h.call('POST', '/bookings', tokens.member, slot())));
    assert.deepEqual(both.map(r => r.status).sort(), [201, 409]);
  } finally { h.stop(); }
});

test('a booking that cannot be saved is 500 and not listed', async () => {
  const h = await start();
  try {
    h.req('json-file').saveJSON = () => { throw new Error('disk full'); };
    assert.deepEqual(statusAndError(await h.call('POST', '/bookings', tokens.member, slot())), [500, 'disk full']);
    assert.deepEqual(await listed(h), []);
  } finally { h.stop(); }
});
