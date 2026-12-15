'use strict';
/* Who sees and may change whose flight plans, DD175 and DD1801: an admin and the
   controller squadron everyone's, anybody else their own. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, tokens } = require('./helpers/boot');
const { createFakeSot } = require('./helpers/fake-sot');

const plan = (id, sub) => ({ id, callSign: 'CS' + id, submittedBy: { sub, name: sub }, status: 'submitted' });
const PLANS = [plan(1, 'u-member'), plan(2, 'u-x')];

/* `squadron` is that of the user Member; the controllers' is CTRL. */
async function start(squadron) {
  const fake = createFakeSot();
  fake.handle({
    get: () => ({ state: 'OK', value: PLANS, asOf: '2026-01-01T00:00:00.000Z', old: false }),
    send: () => ({ ok: true, result: {} }),
  });
  const h = await boot({
    routers: ['flight-plans', 'fpl1801'], sot: fake,
    files: {
      'flight-plans.json': PLANS,
      'flight-plans-config.json': { controllerSquadron: 'CTRL', notifyChannelId: '' },
      'members.json': { 1: { id: '1', callsign: 'member', autoSquadron: squadron, active: true } },
    },
  });
  return { ...h, fake };
}

const ids = async (h, token) => [
  (await h.call('GET', '/flight-plans', token)).body.map(p => p.id),
  (await h.call('GET', '/fpl1801', token)).body.plans.map(p => p.id),
];

test('a member of another squadron sees only their own plans and changes no other', async () => {
  const h = await start('101');
  try {
    assert.deepEqual(await ids(h, tokens.member), [[1], [1]]);
    assert.equal((await h.call('GET', '/flight-plans/config', tokens.member)).body.isController, false);
    for (const [method, path] of [['DELETE', '/flight-plans/2'], ['DELETE', '/fpl1801/2'], ['PATCH', '/flight-plans/1/baseops'], ['PATCH', '/flight-plans/2/baseops']]) {
      assert.deepEqual([path, (await h.call(method, path, tokens.member, {})).status], [path, 403]);
    }
    assert.equal(h.fake.sends.length, 0);
    assert.deepEqual(await ids(h, tokens.admin), [[1, 2], [1, 2]]);
    assert.equal((await h.call('DELETE', '/flight-plans/1', tokens.member)).status, 200);
    assert.equal((await h.call('DELETE', '/fpl1801/1', tokens.member)).status, 200);
  } finally { h.stop(); }
});

for (const [who, token, squadron] of [['a controller', tokens.member, 'CTRL'], ['an admin', tokens.admin, '101']]) {
  test(who + ' sees every plan and may change it', async () => {
    const h = await start(squadron);
    try {
      assert.deepEqual(await ids(h, token), [[1, 2], [1, 2]]);
      assert.equal((await h.call('PATCH', '/flight-plans/2/baseops', token, { approvalSignature: 'X' })).body.status, 'approved');
      assert.equal((await h.call('DELETE', '/flight-plans/2', token)).status, 200);
      assert.equal((await h.call('DELETE', '/fpl1801/2', token)).status, 200);
      assert.deepEqual(h.fake.sends.map(s => s.body), [{ op: 'delete', id: 2 }]);
    } finally { h.stop(); }
  });
}
