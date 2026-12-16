'use strict';
/* Airspace bookings live in the SOT (docs/adr/0182), with ids written A<n>;
   controller (and legacy range) bookings stay in bookings.json. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { tokens, boot, iso } = require('./helpers-routes');
const { invalidBody } = require('./helpers/fake-sot');
const { airspaceSot, sotBooking, clash, ASOF } = require('./helpers/airspace-sot');
const { until } = require('./helpers/boot');

const REF = { theater: 'Syria', airspaceId: 'MOAE' };
const BLOCK = { floor: { value: 5000, unit: 'MSL' }, ceiling: { value: 150, unit: 'FL' } };
const body = (o) => ({ resourceType: 'airspace', airspaceRef: REF, startTime: iso(1), endTime: iso(2), ...o });
const GCI = { controllers: [{ id: 'gci', name: 'GCI', frequency: '265.5' }] };

test('book: sends op book and answers 201 with id A1 in the web field names; it is no local booking', async () => {
  const h = await boot();
  try {
    airspaceSot(h.fake);
    const start = iso(1), end = iso(2);
    const given = { ...BLOCK, callsigns: ['VIPER 1'] };
    const r = await h.call('POST', '/bookings', tokens.member, body({ startTime: start, endTime: end, ...given }));
    assert.equal(r.status, 201);
    assert.deepEqual(r.body, {
      id: 'A1', resourceType: 'airspace', airspaceRef: REF, ...given,
      startTime: start, endTime: end, bookedBy: { sub: 'u-member', name: 'Member' }, createdAt: '2026-11-30T12:00:00.000Z',
    });
    assert.deepEqual(h.fake.sends, [{
      domain: 'bookings', item: 'airspace', actor: { sub: 'u-member', name: 'Member' },
      body: { op: 'book', booking: { airspaceRef: REF, startUtc: start, endUtc: end, ...given, bookedBy: { sub: 'u-member', name: 'Member' } } },
    }]);
    h.req('sot').setSotForTest(null);
    assert.deepEqual((await h.call('GET', '/bookings', tokens.member)).body.bookings, []);
  } finally { h.stop(); }
});

/* Boots with a Discord that only keeps what is posted. */
async function withDiscord(fn) {
  const h = await boot({ env: { DISCORD_BOT_TOKEN: 't' }, resources: { notifyChannelId: '123' } });
  const posts = [];
  h.req('discord-client').discordPost = async (path, message) => { posts.push(message); };
  try { await fn(h, posts); } finally { h.stop(); }
}
const fieldsOf = (post) => Object.fromEntries(post.embeds[0].fields.map(f => [f.name, f.value]));

test('the Discord notice names the area, the block and the callsigns', () => withDiscord(async (h, posts) => {
  airspaceSot(h.fake);
  await h.call('POST', '/bookings', tokens.member, body({ ...BLOCK, callsigns: ['VIPER 1', 'COLT 2'] }));
  await until(() => posts.length === 1, 'the notice');
  const fields = fieldsOf(posts[0]);
  assert.equal(fields.Airspace, 'MOA East (MOAE)');
  assert.equal(fields.Frequency, '251');
  assert.equal(fields.Block, '5000–FL150');
  assert.equal(fields.Callsigns, 'VIPER 1, COLT 2');
}));

test('a booking of the whole area is announced with the area\'s own limits', () => withDiscord(async (h, posts) => {
  airspaceSot(h.fake);
  await h.call('POST', '/bookings', tokens.member, body());
  await until(() => posts.length === 1, 'the notice');
  assert.equal(fieldsOf(posts[0]).Block, '5000–FL250');
  assert.equal(fieldsOf(posts[0]).Callsigns, '—');
}));

test('a booking the re-read does not find answers 201 with its id only, and is not announced', () => withDiscord(async (h, posts) => {
  h.fake.handle({
    get: () => ({ state: 'OK', value: [], asOf: ASOF }),
    send: () => ({ ok: true, seq: 7, result: { id: 7 } }),
  });
  const r = await h.call('POST', '/bookings', tokens.member, body());
  assert.deepEqual([r.status, r.body], [201, { id: 'A7' }]);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(posts.length, 0);
}));

test('a refusal passes through: the booking in the way, and a 400\'s field message', async () => {
  const h = await boot();
  try {
    const ctl = airspaceSot(h.fake);
    ctl.refuse = clash;
    const r = await h.call('POST', '/bookings', tokens.member, body());
    assert.equal(r.status, 409);
    assert.deepEqual(r.body, { error: 'Already booked', conflict: clash.conflict });
    ctl.refuse = invalidBody('callsigns must be at most 32 names');
    const bad = await h.call('POST', '/bookings', tokens.member, body());
    assert.deepEqual([bad.status, bad.body], [400, { error: 'callsigns must be at most 32 names' }]);
  } finally { h.stop(); }
});

test('SOT down: POST is 503 bookings unavailable, GET keeps the last answer as OLD with its asOf', async () => {
  const h = await boot();
  try {
    airspaceSot(h.fake, [sotBooking(1, 'u-member', iso(1), iso(2))]);
    const first = await h.call('GET', '/bookings', tokens.member);
    assert.deepEqual(first.body.airspace, { state: 'OK', asOf: ASOF });
    h.fake.setDown(true);
    const post = await h.call('POST', '/bookings', tokens.member, body());
    assert.equal(post.status, 503);
    assert.deepEqual(post.body, { error: 'bookings unavailable' });
    const r = await h.call('GET', '/bookings', tokens.member);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.airspace, { state: 'OLD', asOf: ASOF });
    assert.deepEqual(r.body.bookings.map(b => b.id), ['A1']);
  } finally { h.stop(); }
});

test('no SOT answer: GET is UNAVAILABLE with the local bookings; an airspace POST is 503', async () => {
  const h = await boot({ bookings: [
    { id: 4, resourceType: 'controller', resourceId: 'gci', startTime: iso(1), endTime: iso(2), bookedBy: { sub: 's', name: 'C' } },
  ], resources: GCI });
  try {
    h.req('sot').setSotForTest(null);
    const r = await h.call('GET', '/bookings', tokens.member);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.airspace, { state: 'UNAVAILABLE', asOf: null });
    assert.deepEqual(r.body.bookings.map(b => b.id), [4]);
    assert.equal((await h.call('POST', '/bookings', tokens.member, body())).status, 503);
  } finally { h.stop(); }
});

test('GET merges the local and the SOT bookings by start time; old airspace entries in bookings.json are ignored', async () => {
  const h = await boot({ bookings: [
    { id: 4, resourceType: 'controller', resourceId: 'gci', startTime: iso(3), endTime: iso(4), bookedBy: { sub: 's', name: 'C' } },
    { id: 5, resourceType: 'airspace', airspaceRef: { theater: 'Syria', airspaceId: 'MOA-1' }, altitude: 8000, startTime: iso(2), endTime: iso(3), bookedBy: { sub: 's', name: 'Old' } },
  ] });
  try {
    airspaceSot(h.fake, [sotBooking(7, 'u-x', iso(5), iso(6)), sotBooking(8, 'u-y', iso(1), iso(2))]);
    const r = await h.call('GET', '/bookings', tokens.member);
    assert.deepEqual(r.body.bookings.map(b => b.id), ['A8', 4, 'A7']);
    assert.deepEqual(r.body.bookings[0].callsigns, []);
    assert.equal(r.body.bookings[0].resourceType, 'airspace');
  } finally { h.stop(); }
});

test('creating a booking on a legacy range is refused', async () => {
  const h = await boot({ resources: { ranges: [{ id: 'r1', name: 'R1', frequency: '251', minAltitude: 0, maxAltitude: 9999 }] } });
  try {
    const r = await h.call('POST', '/bookings', tokens.member, { resourceType: 'range', resourceId: 'r1', startTime: iso(1), endTime: iso(2), altitude: 5000 });
    assert.equal(r.status, 409);
  } finally { h.stop(); }
});

test('PUT A1: the owner or an admin changes it, and only the given fields are sent', async () => {
  const h = await boot();
  try {
    const ctl = airspaceSot(h.fake, [sotBooking(1, 'u-member', iso(1), iso(2), BLOCK)]);
    assert.equal((await h.call('PUT', '/bookings/A1', tokens.member2, { callsigns: ['COLT 2'] })).status, 403);
    assert.equal(h.fake.sends.length, 0);
    const ok = await h.call('PUT', '/bookings/A1', tokens.member, { callsigns: ['COLT 2'] });
    assert.equal(ok.status, 200);
    assert.deepEqual([ok.body.id, ok.body.callsigns, ok.body.floor], ['A1', ['COLT 2'], BLOCK.floor]);
    const end = iso(3);
    await h.call('PUT', '/bookings/A1', tokens.admin, { endTime: end, ceiling: null });
    assert.deepEqual(h.fake.sends.map(s => s.body), [
      { op: 'change', id: 1, callsigns: ['COLT 2'] },
      { op: 'change', id: 1, endUtc: end, ceiling: null },
    ]);
    ctl.refuse = clash;
    const refused = await h.call('PUT', '/bookings/A1', tokens.admin, { floor: null });
    assert.deepEqual([refused.status, refused.body.conflict], [409, clash.conflict]);
  } finally { h.stop(); }
});

test('DELETE A1 sends op cancel; a non-owner is 403', async () => {
  const h = await boot();
  try {
    airspaceSot(h.fake, [sotBooking(1, 'u-member', iso(1), iso(2))]);
    assert.equal((await h.call('DELETE', '/bookings/A1', tokens.member2)).status, 403);
    assert.equal(h.fake.sends.length, 0);
    assert.equal((await h.call('DELETE', '/bookings/A1', tokens.member)).status, 200);
    assert.deepEqual(h.fake.sends[0].body, { op: 'cancel', id: 1 });
    assert.deepEqual(h.fake.sends[0].actor, { sub: 'u-member', name: 'Member' });
  } finally { h.stop(); }
});

test('PUT and DELETE of an A id while the list is old are 503, and nothing is sent', async () => {
  const h = await boot();
  try {
    airspaceSot(h.fake, [sotBooking(1, 'u-member', iso(1), iso(2))]);
    await h.call('GET', '/bookings', tokens.member);
    h.fake.setDown(true);
    assert.deepEqual((await h.call('DELETE', '/bookings/A1', tokens.member)).body, { error: 'bookings unavailable' });
    assert.equal((await h.call('PUT', '/bookings/A1', tokens.member, { callsigns: [] })).status, 503);
    assert.equal(h.fake.sends.length, 0);
  } finally { h.stop(); }
});

test('ids: 99 with no local 99, A99 unknown to the SOT and a malformed id are 404', async () => {
  const h = await boot({ bookings: [
    { id: 5, resourceType: 'airspace', airspaceRef: { theater: 'Syria', airspaceId: 'MOA-1' }, altitude: 8000, startTime: iso(2), endTime: iso(3), bookedBy: { sub: 'u-member', name: 'Old' } },
  ] });
  try {
    airspaceSot(h.fake);
    assert.equal((await h.call('DELETE', '/bookings/99', tokens.admin)).status, 404);
    assert.equal((await h.call('DELETE', '/bookings/A99', tokens.admin)).status, 404);
    assert.equal((await h.call('DELETE', '/bookings/A0', tokens.admin)).status, 404);
    assert.equal((await h.call('DELETE', '/bookings/abc', tokens.admin)).status, 404);
    assert.equal((await h.call('PUT', '/bookings/A1x', tokens.admin, { callsigns: [] })).status, 404);
    assert.equal((await h.call('DELETE', '/bookings/5', tokens.member)).status, 404, 'an old airspace entry is ignored');
    assert.equal(h.fake.sends.length, 0);
  } finally { h.stop(); }
});

test('a controller booking is edited and cancelled locally', async () => {
  const h = await boot({ resources: GCI, bookings: [
    { id: 4, resourceType: 'controller', resourceId: 'gci', startTime: iso(1), endTime: iso(2), bookedBy: { sub: 'u-member', name: 'M' } },
  ] });
  try {
    airspaceSot(h.fake);
    const moved = await h.call('PUT', '/bookings/4', tokens.member, { startTime: iso(3), endTime: iso(4) });
    assert.equal(moved.status, 200);
    assert.equal(moved.body.id, 4);
    assert.equal((await h.call('DELETE', '/bookings/4', tokens.member)).status, 200);
    assert.deepEqual((await h.call('GET', '/bookings', tokens.member)).body.bookings, []);
    assert.equal(h.fake.sends.length, 0);
  } finally { h.stop(); }
});

test('the range migration, its legacy list and crc-sync\'s calendar read are gone', async () => {
  const h = await boot({ resources: { ranges: [{ id: 'r1', name: 'R1', frequency: '251', minAltitude: 0, maxAltitude: 9999 }] } });
  try {
    assert.equal((await h.call('POST', '/booking-resources/ranges/r1/migrate', tokens.admin, { theater: 'Syria', airspaceId: 'MOA-1' })).status, 404);
    assert.equal((await h.call('GET', '/booking-resources/ranges/legacy', tokens.admin)).status, 404);
    assert.equal((await h.call('GET', '/bookings/service/upcoming')).status, 404);
  } finally { h.stop(); }
});
