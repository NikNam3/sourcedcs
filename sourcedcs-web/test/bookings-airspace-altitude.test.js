'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { tokens, boot, fakeRegistry, def, iso } = require('./helpers-routes');
const { airspaceSot } = require('./helpers/airspace-sot');

const REG = () => fakeRegistry({ Syria: [def('MOA-1', 5000, 25000), def('OPEN-1', null, null)], Caucasus: [def('MOA-1', 1000, 2000)] });
const body = (o) => Object.assign({ resourceType: 'airspace', airspaceRef: { theater: 'Syria', airspaceId: 'MOA-1' }, startTime: iso(1), endTime: iso(2), altitude: 10000 }, o);

/* Its own file: bookingLimiter allows 20 POSTs a minute per process. The web
   checks the registry band before it sends; a refused altitude sends nothing. */
test('an unlimited airspace still needs a whole number of feet in 0..100000 (the schema bounds)', async () => {
  const h = await boot(REG());
  try {
    airspaceSot(h.fake);
    const open = (altitude) => body({ airspaceRef: { theater: 'Syria', airspaceId: 'OPEN-1' }, altitude });
    for (const bad of [-5000, 100001, 1500.5, '']) {
      assert.equal((await h.call('POST', '/bookings', tokens.member, open(bad))).status, 400, String(bad));
    }
    assert.equal(h.fake.sends.length, 0);
    assert.equal((await h.call('POST', '/bookings', tokens.member, open(100000))).status, 201);
  } finally { h.stop(); }
});

test('altitude outside the registry limits is refused; null limits mean unbounded; bounds are inclusive', async () => {
  const h = await boot(REG());
  try {
    airspaceSot(h.fake);
    assert.equal((await h.call('POST', '/bookings', tokens.member, body({ altitude: 4000 }))).status, 400);
    assert.equal((await h.call('POST', '/bookings', tokens.member, body({ altitude: 25001 }))).status, 400);
    assert.equal((await h.call('POST', '/bookings', tokens.member, body({ altitude: 'abc' }))).status, 400);
    assert.equal(h.fake.sends.length, 0);
    assert.equal((await h.call('POST', '/bookings', tokens.member, body({ altitude: 25000 }))).status, 201);
    const open = body({ airspaceRef: { theater: 'Syria', airspaceId: 'OPEN-1' }, altitude: 45000 });
    assert.equal((await h.call('POST', '/bookings', tokens.member, open)).status, 201);
  } finally { h.stop(); }
});

test('the same airspace id in another theater has its own limits', async () => {
  const h = await boot(REG());
  try {
    airspaceSot(h.fake);
    const r = await h.call('POST', '/bookings', tokens.member, body({ airspaceRef: { theater: 'Caucasus', airspaceId: 'MOA-1' }, altitude: 10000 }));
    assert.equal(r.status, 400);
    assert.match(r.body.error, /1000 ft to 2000 ft/);
  } finally { h.stop(); }
});
