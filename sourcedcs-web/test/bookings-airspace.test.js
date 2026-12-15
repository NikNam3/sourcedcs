'use strict';
/* Airspace bookings live in the SOT (docs/wip/DES-SSOT-P04.md section 5.2), with
   ids written A<n>; controller (and legacy range) bookings stay in bookings.json. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { tokens, boot, fakeRegistry, def, iso } = require('./helpers-routes');
const { invalidBody } = require('./helpers/fake-sot');
const { airspaceSot, sotBooking, ASOF } = require('./helpers/airspace-sot');

const REG = () => fakeRegistry({ Syria: [def('MOA-1', 5000, 25000), def('OPEN-1', null, null)] });
const body = (o) => Object.assign({ resourceType: 'airspace', airspaceRef: { theater: 'Syria', airspaceId: 'MOA-1' }, startTime: iso(1), endTime: iso(2), altitude: 10000 }, o);
const GCI = { controllers: [{ id: 'gci', name: 'GCI', frequency: '265.5' }] };

test('book: sends op book and answers 201 with id A1 in the web field names; it is no local booking', async () => {
  const h = await boot(REG());
  try {
    airspaceSot(h.fake);
    const start = iso(1), end = iso(2);
    const r = await h.call('POST', '/bookings', tokens.member, body({ startTime: start, endTime: end }));
    assert.equal(r.status, 201);
    assert.deepEqual(r.body, {
      id: 'A1', resourceType: 'airspace', airspaceRef: { theater: 'Syria', airspaceId: 'MOA-1' }, altitude: 10000,
      startTime: start, endTime: end, bookedBy: { sub: 'u-member', name: 'Member' }, createdAt: '2026-11-30T12:00:00.000Z',
    });
    assert.equal(h.fake.sends.length, 1);
    const s = h.fake.sends[0];
    assert.deepEqual([s.domain, s.item], ['bookings', 'airspace']);
    assert.deepEqual(s.body, { op: 'book', booking: {
      airspaceRef: { theater: 'Syria', airspaceId: 'MOA-1' }, altitudeFt: 10000, startUtc: start, endUtc: end,
      bookedBy: { sub: 'u-member', name: 'Member' },
    } });
    assert.deepEqual(s.actor, { sub: 'u-member', name: 'Member' });
    h.req('sot').setSotForTest(null);
    assert.deepEqual((await h.call('GET', '/bookings', tokens.member)).body.bookings, []);
  } finally { h.stop(); }
});

test('book: a booking the re-read does not find answers 201 with its id only, and sends no Discord notice', async () => {
  const h = await boot(REG());
  const notices = h.req('booking-notices');
  const real = notices.notifyBooked;
  const noticed = [];
  notices.notifyBooked = (...a) => { noticed.push(a); };
  try {
    h.fake.handle({
      get: () => ({ state: 'OK', value: [], asOf: ASOF }),
      send: () => ({ ok: true, seq: 7, result: { id: 7 } }),
    });
    const r = await h.call('POST', '/bookings', tokens.member, body());
    assert.equal(r.status, 201);
    assert.deepEqual(r.body, { id: 'A7' });
    assert.equal(noticed.length, 0);
  } finally { notices.notifyBooked = real; h.stop(); }
});

test('book: a booking the re-read finds sends the Discord notice', async () => {
  const h = await boot(REG());
  const notices = h.req('booking-notices');
  const real = notices.notifyBooked;
  const noticed = [];
  notices.notifyBooked = (...a) => { noticed.push(a); };
  try {
    airspaceSot(h.fake);
    const r = await h.call('POST', '/bookings', tokens.member, body());
    assert.equal(r.status, 201);
    assert.equal(noticed.length, 1);
    assert.equal(noticed[0][0].id, 'A1');
  } finally { notices.notifyBooked = real; h.stop(); }
});

test('book: the SOT\'s 409 passes through with its text, and a 400 with its field message', async () => {
  const h = await boot(REG());
  try {
    const ctl = airspaceSot(h.fake);
    ctl.refuse = { ok: false, status: 409, error: 'Airspace already booked at 10000ft in an overlapping time window — choose an altitude at least 999ft away' };
    const r = await h.call('POST', '/bookings', tokens.member, body());
    assert.equal(r.status, 409);
    assert.equal(r.body.error, ctl.refuse.error);
    ctl.refuse = invalidBody('bookedBy.name must be a string');
    const bad = await h.call('POST', '/bookings', tokens.member, body());
    assert.equal(bad.status, 400);
    assert.equal(bad.body.error, 'bookedBy.name must be a string');
  } finally { h.stop(); }
});

test('SOT down: POST is 503 bookings unavailable, GET keeps the last answer as OLD with its asOf', async () => {
  const h = await boot(REG());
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
  const h = await boot(REG(), { bookings: [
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
  const h = await boot(REG(), { bookings: [
    { id: 4, resourceType: 'controller', resourceId: 'gci', startTime: iso(3), endTime: iso(4), bookedBy: { sub: 's', name: 'C' } },
    { id: 5, resourceType: 'airspace', airspaceRef: { theater: 'Syria', airspaceId: 'MOA-1' }, altitude: 8000, startTime: iso(2), endTime: iso(3), bookedBy: { sub: 's', name: 'Old' } },
  ] });
  try {
    airspaceSot(h.fake, [sotBooking(7, 'u-x', iso(5), iso(6)), sotBooking(8, 'u-y', iso(1), iso(2))]);
    const r = await h.call('GET', '/bookings', tokens.member);
    assert.deepEqual(r.body.bookings.map(b => b.id), ['A8', 4, 'A7']);
    assert.equal(r.body.bookings[0].altitude, 10000);
    assert.equal(r.body.bookings[0].resourceType, 'airspace');
  } finally { h.stop(); }
});

test('unknown airspace is 404 and crc-sync down is 503, nothing sent; a controller booking still works locally', async () => {
  const h = await boot(fakeRegistry({ Syria: 'DOWN' }), { resources: GCI });
  try {
    airspaceSot(h.fake);
    assert.equal((await h.call('POST', '/bookings', tokens.member, body())).status, 503);
    const c = await h.call('POST', '/bookings', tokens.member, { resourceType: 'controller', resourceId: 'gci', startTime: iso(1), endTime: iso(2) });
    assert.equal(c.status, 201);
    assert.deepEqual((await h.call('GET', '/bookings', tokens.member)).body.bookings, [c.body]);
    assert.equal(h.fake.sends.length, 0);
  } finally { h.stop(); }
  const h2 = await boot(REG());
  try {
    airspaceSot(h2.fake);
    assert.equal((await h2.call('POST', '/bookings', tokens.member, body({ airspaceRef: { theater: 'Syria', airspaceId: 'NOPE' } }))).status, 404);
    assert.equal(h2.fake.sends.length, 0);
  } finally { h2.stop(); }
});

test('creating a booking on a legacy range is refused', async () => {
  const h = await boot(REG(), { resources: { ranges: [{ id: 'r1', name: 'R1', frequency: '251', minAltitude: 0, maxAltitude: 9999 }] } });
  try {
    const r = await h.call('POST', '/bookings', tokens.member, { resourceType: 'range', resourceId: 'r1', startTime: iso(1), endTime: iso(2), altitude: 5000 });
    assert.equal(r.status, 409);
  } finally { h.stop(); }
});

test('PUT A1: owner only, the limits re-checked, then op move; the SOT\'s 409 passes through', async () => {
  const h = await boot(REG());
  try {
    const start = iso(1), end = iso(2);
    const ctl = airspaceSot(h.fake, [sotBooking(1, 'u-member', start, end)]);
    assert.equal((await h.call('PUT', '/bookings/A1', tokens.member2, { altitude: 12000 })).status, 403);
    assert.equal((await h.call('PUT', '/bookings/A1', tokens.member, { altitude: 30000 })).status, 400);
    assert.equal(h.fake.sends.length, 0);
    const ok = await h.call('PUT', '/bookings/A1', tokens.member, { altitude: 12000 });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.id, 'A1');
    assert.equal(ok.body.altitude, 12000);
    assert.deepEqual(h.fake.sends[0].body, { op: 'move', id: 1, startUtc: start, endUtc: end, altitudeFt: 12000 });
    ctl.refuse = { ok: false, status: 409, error: 'Airspace already booked at 12500ft in an overlapping time window — choose an altitude at least 999ft away' };
    const clash = await h.call('PUT', '/bookings/A1', tokens.admin, { altitude: 13000 });
    assert.equal(clash.status, 409);
    assert.equal(clash.body.error, ctl.refuse.error);
  } finally { h.stop(); }
});

test('DELETE A1 sends op cancel, also while crc-sync is down; a non-owner is 403', async () => {
  const reg = REG();
  const h = await boot(reg);
  try {
    airspaceSot(h.fake, [sotBooking(1, 'u-member', iso(1), iso(2))]);
    reg.listAirspaces = async () => ({ ok: false, reason: 'down' });
    assert.equal((await h.call('DELETE', '/bookings/A1', tokens.member2)).status, 403);
    assert.equal(h.fake.sends.length, 0);
    const r = await h.call('DELETE', '/bookings/A1', tokens.member);
    assert.equal(r.status, 200);
    assert.deepEqual(h.fake.sends[0].body, { op: 'cancel', id: 1 });
    assert.deepEqual(h.fake.sends[0].actor, { sub: 'u-member', name: 'Member' });
  } finally { h.stop(); }
});

test('PUT and DELETE of an A id while the list is old are 503, and nothing is sent', async () => {
  const h = await boot(REG());
  try {
    airspaceSot(h.fake, [sotBooking(1, 'u-member', iso(1), iso(2))]);
    await h.call('GET', '/bookings', tokens.member);
    h.fake.setDown(true);
    assert.deepEqual((await h.call('DELETE', '/bookings/A1', tokens.member)).body, { error: 'bookings unavailable' });
    assert.equal((await h.call('PUT', '/bookings/A1', tokens.member, { altitude: 12000 })).status, 503);
    assert.equal(h.fake.sends.length, 0);
  } finally { h.stop(); }
});

test('ids: 99 with no local 99, A99 unknown to the SOT and a malformed id are 404', async () => {
  const h = await boot(REG(), { bookings: [
    { id: 5, resourceType: 'airspace', airspaceRef: { theater: 'Syria', airspaceId: 'MOA-1' }, altitude: 8000, startTime: iso(2), endTime: iso(3), bookedBy: { sub: 'u-member', name: 'Old' } },
  ] });
  try {
    airspaceSot(h.fake);
    assert.equal((await h.call('DELETE', '/bookings/99', tokens.admin)).status, 404);
    assert.equal((await h.call('DELETE', '/bookings/A99', tokens.admin)).status, 404);
    assert.equal((await h.call('DELETE', '/bookings/A0', tokens.admin)).status, 404);
    assert.equal((await h.call('DELETE', '/bookings/abc', tokens.admin)).status, 404);
    assert.equal((await h.call('PUT', '/bookings/A1x', tokens.admin, { altitude: 9000 })).status, 404);
    assert.equal((await h.call('DELETE', '/bookings/5', tokens.member)).status, 404, 'an old airspace entry is ignored');
    assert.equal(h.fake.sends.length, 0);
  } finally { h.stop(); }
});

test('a controller booking is edited and cancelled locally', async () => {
  const h = await boot(REG(), { resources: GCI, bookings: [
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
  const h = await boot(REG(), { resources: { ranges: [{ id: 'r1', name: 'R1', frequency: '251', minAltitude: 0, maxAltitude: 9999 }] } });
  try {
    assert.equal((await h.call('POST', '/booking-resources/ranges/r1/migrate', tokens.admin, { theater: 'Syria', airspaceId: 'MOA-1' })).status, 404);
    assert.equal((await h.call('GET', '/booking-resources/ranges/legacy', tokens.admin)).status, 404);
    assert.equal((await h.call('GET', '/bookings/service/upcoming')).status, 404);
  } finally { h.stop(); }
});
