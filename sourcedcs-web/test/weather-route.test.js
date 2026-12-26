'use strict';
/* /api/weather and /api/dcs-host: the SOT's weather documents through the website (docs/adr/0192). */
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, tokens } = require('./helpers/boot');
const { createFakeSot, invalidBody } = require('./helpers/fake-sot');

const HOST = 'host-token';
const ok = (value) => ({ state: 'OK', value, asOf: '2026-12-22T15:35:00.000Z' });
const FIELDS = { offsetMs: -34500000, atZuluMs: 1, fields: { LTAG: { name: 'Incirlik', taf: 'TAF LTAG' } }, area: [] };
const ITEMS = {
  fields: ok(FIELDS), plan: ok({ restartHourZ: 6 }), request: { state: 'NONE', reason: 'NOTHING_STORED' }, start: ok({ mode: 'PACKAGE' }), package: ok({ version: 1 }),
  'cloud-presets': ok([{ key: 'Preset3', record: { layers: [{ cover: 'SCT' }, { cover: 'FEW' }], precipitation: 'NONE', baseMinM: 840, baseMaxM: 2520, readable: 'x' } }]),
};

async function web(t, items = {}) {
  const sot = createFakeSot();
  sot.handle({ get: (domain, item) => { assert.equal(domain, 'weather'); return { ...ITEMS, ...items }[item]; }, send: () => ({ ok: true, seq: 1 }) });
  const app = await boot({ routers: ['weather', 'dcs-host'], sot, env: { DCS_HOST_TOKEN: HOST } });
  t.after(app.stop);
  return { sot, call: app.call };
}

test('everybody reads the reports, and nothing of the plan', async (t) => {
  const { sot, call } = await web(t);
  const { status, body } = await call('GET', '/weather');
  assert.equal(status, 200);
  assert.deepEqual(body, { ...FIELDS, asOf: '2026-12-22T15:35:00.000Z', old: false });
  sot.setDown(true);
  assert.equal((await call('GET', '/weather')).body.old, true);
});

test('no reports: an error, never a default', async (t) => {
  const { call } = await web(t, { fields: { state: 'NONE', reason: 'NOTHING_STORED' } });
  assert.ok((await call('GET', '/weather')).status >= 400);
});

test('only an admin or a squadron lead reads the plan or changes the weather', async (t) => {
  const { sot, call } = await web(t);
  assert.equal((await call('GET', '/weather/admin')).status, 401);
  assert.equal((await call('GET', '/weather/admin', tokens.member)).status, 403);
  assert.equal((await call('POST', '/weather/request', tokens.member, { kind: 'REROLL' })).status, 403);
  assert.equal(sot.sends.length, 0);
  const { status, body } = await call('GET', '/weather/admin', tokens.admin);
  assert.equal(status, 200);
  assert.deepEqual(body, {
    plan: { restartHourZ: 6 }, request: null, start: { mode: 'PACKAGE' }, tafs: { LTAG: 'TAF LTAG' },
    presets: [{ key: 'Preset3', baseMinM: 840, baseMaxM: 2520, covers: ['SCT', 'FEW'], precipitation: 'NONE' }],
  });
  assert.deepEqual((await call('GET', '/weather/admin', tokens.lead)).body, body);
  assert.equal((await call('POST', '/weather/request', tokens.lead, { kind: 'REROLL' })).status, 201);
  assert.equal(sot.sends[0].actor.sub, 'u-lead');
});

test("an admin's request goes to the SOT with an id of its own and their name; its refusal comes back", async (t) => {
  const { sot, call } = await web(t);
  const weather = { visibilityM: 5000 };
  const sent = await call('POST', '/weather/request', tokens.admin, { kind: 'SET', weather, by: 'someone else' });
  assert.equal(sent.status, 201);
  assert.deepEqual(sot.sends[0], { domain: 'weather', item: 'request', actor: { sub: 'u-admin', name: 'Admin Name' },
    body: { op: 'set', value: { id: sent.body.id, kind: 'SET', weather, start: null } } });
  await call('POST', '/weather/request', tokens.admin, { kind: 'REROLL' });
  assert.deepEqual(Object.keys(sot.sends[1].body.value), ['id', 'kind']);
  sot.handle({ send: () => invalidBody('Cloud base out of range: 2800 ft to 8300 ft MSL') });
  const refused = await call('POST', '/weather/request', tokens.admin, { kind: 'SET', weather });
  assert.equal(refused.status, 400);
  assert.match(JSON.stringify(refused.body), /Cloud base out of range/);
});

test('the DCS machine gets the package and reports its start, with its token only', async (t) => {
  const { sot, call } = await web(t);
  for (const token of [undefined, 'wrong', tokens.admin]) {
    assert.equal((await call('GET', '/dcs-host/mission', token)).status, 401);
    assert.equal((await call('POST', '/dcs-host/start', token, {})).status, 401);
  }
  assert.deepEqual((await call('GET', '/dcs-host/mission', HOST)).body, { version: 1 });
  assert.equal((await call('POST', '/dcs-host/start', HOST, { mode: 'SAVED' })).status, 200);
  assert.deepEqual([sot.sends[0].item, sot.sends[0].body, sot.sends[0].actor.name], ['start', { op: 'set', value: { mode: 'SAVED' } }, 'DCS host']);
});

test('without a DCS host token on the server, nobody gets in', async (t) => {
  const app = await boot({ routers: ['dcs-host'], sot: createFakeSot(), env: { DCS_HOST_TOKEN: '' } });
  t.after(app.stop);
  assert.equal((await app.call('GET', '/dcs-host/mission', '')).status, 503);
});
