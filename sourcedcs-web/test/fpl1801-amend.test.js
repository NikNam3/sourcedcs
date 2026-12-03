'use strict';
/* PUT /api/fpl1801/:id amends a plan in one SOT change (DES-V26 section 3):
   the same owner rule as DELETE, the id kept. A scripted fake SOT. */
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const store = require('../store');
const sot = require('../sot');
const { tokens } = require('./helpers-routes');
const { createFakeSot, invalidBody } = require('./helpers/fake-sot');

const ASOF = '2026-12-03T12:00:00.000Z';
const plan = (id, sub, aircraftId, extra) => Object.assign({
  id, aircraftId, depAerodrome: 'OLKA', destAerodrome: 'OLBA', status: 'submitted',
  submittedAt: '2026-12-03T10:00:00.000Z', submittedBy: { sub, name: sub },
}, extra);
const okList = (plans) => () => ({ state: 'OK', value: plans, asOf: ASOF });
const amending = { aircraftId: 'viper11', depAerodrome: 'OLKA', destAerodrome: 'OLBA', depTime: '1300' };

async function boot() {
  const saved = { saveJSON: store.saveJSON, pilotRegistry: store.state.pilotRegistry };
  store.saveJSON = () => {};
  store.state.pilotRegistry = {};
  const fake = createFakeSot();
  sot.setSotForTest(fake);
  const app = express();
  app.use(express.json());
  app.use('/api', require('../routes/fpl1801'));
  const srv = await new Promise(r => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const base = 'http://127.0.0.1:' + srv.address().port + '/api';
  const call = async (method, path, token, body) => {
    const res = await fetch(base + path, {
      method,
      headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}),
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch { json = text; }
    return { status: res.status, body: json };
  };
  const stop = () => {
    srv.close();
    sot.setSotForTest(undefined);
    store.saveJSON = saved.saveJSON;
    store.state.pilotRegistry = saved.pilotRegistry;
  };
  return { call, stop, fake };
}

test('PUT by the filer sends op amend with the plan id and answers the re-read plan', async () => {
  const { call, stop, fake } = await boot();
  try {
    let amended = false;
    fake.handle({
      get: () => okList([plan(5, 'u-member', 'VIPER11', amended ? { depTime: '1300', amendedAt: ASOF } : {})])(),
      send: () => { amended = true; return { ok: true, seq: 4, result: { id: 5 } }; },
    });
    const r = await call('PUT', '/fpl1801/5', tokens.member, { ...amending, id: 99, submittedAt: 'x', status: 'y' });
    assert.equal(r.status, 200);
    assert.equal(r.body.id, 5);
    assert.equal(r.body.depTime, '1300');
    assert.equal(fake.sends.length, 1);
    const s = fake.sends[0];
    assert.deepEqual([s.domain, s.item, s.body.op, s.body.id], ['flight-plans', 'dd1801', 'amend', 5]);
    assert.equal(s.body.plan.aircraftId, 'viper11');
    assert.equal(s.body.plan.depTime, '1300');
    assert.equal(s.body.plan.id, undefined);
    assert.equal(s.body.plan.submittedAt, undefined);
    assert.equal(s.body.plan.status, undefined);
    assert.deepEqual(s.body.plan.submittedBy, { sub: 'u-member', name: 'u-member' });
    assert.deepEqual(s.actor, { sub: 'u-member', name: 'Member' });
  } finally { stop(); }
});

test('PUT by another non-admin user is 403 and nothing is sent', async () => {
  const { call, stop, fake } = await boot();
  try {
    fake.handle({ get: okList([plan(5, 'u-member', 'VIPER11')]) });
    const r = await call('PUT', '/fpl1801/5', tokens.member2, amending);
    assert.equal(r.status, 403);
    assert.equal(fake.sends.length, 0);
  } finally { stop(); }
});

test('PUT by an admin is allowed and keeps the filer', async () => {
  const { call, stop, fake } = await boot();
  try {
    fake.handle({ get: okList([plan(5, 'u-member', 'VIPER11')]), send: () => ({ ok: true, seq: 4, result: { id: 5 } }) });
    const r = await call('PUT', '/fpl1801/5', tokens.admin, amending);
    assert.equal(r.status, 200);
    assert.equal(fake.sends[0].body.op, 'amend');
    assert.deepEqual(fake.sends[0].body.plan.submittedBy, { sub: 'u-member', name: 'u-member' });
    assert.deepEqual(fake.sends[0].actor, { sub: 'u-admin', name: 'Admin Name' });
  } finally { stop(); }
});

test('PUT: an unknown id is 404; the SOT\'s 400, 404 and 409 pass through', async () => {
  const { call, stop, fake } = await boot();
  try {
    fake.handle({ get: okList([plan(5, 'u-member', 'VIPER11')]) });
    assert.equal((await call('PUT', '/fpl1801/6', tokens.member, amending)).status, 404);
    assert.equal(fake.sends.length, 0);
    for (const [answer, status] of [
      [invalidBody('Field 13 (Departure Aerodrome) is required.'), 400],
      [{ ok: false, status: 404, error: 'Flight plan not found' }, 404],
      [{ ok: false, status: 409, error: 'An active flight plan already exists for callsign COLT21 (FPL-2).' }, 409],
    ]) {
      fake.handle({ send: () => answer });
      const r = await call('PUT', '/fpl1801/5', tokens.member, amending);
      assert.equal(r.status, status);
      assert.equal(r.body.error, answer.detail ?? answer.error);
    }
  } finally { stop(); }
});

test('PUT: an invalid body is 400; while the list is old it is 503; nothing is sent', async () => {
  const { call, stop, fake } = await boot();
  try {
    fake.handle({ get: okList([plan(5, 'u-member', 'VIPER11')]) });
    assert.equal((await call('PUT', '/fpl1801/5', tokens.member, [1])).status, 400);
    await call('GET', '/fpl1801', tokens.member);
    fake.setDown(true);
    const r = await call('PUT', '/fpl1801/5', tokens.member, amending);
    assert.equal(r.status, 503);
    assert.equal(fake.sends.length, 0);
  } finally { stop(); }
});
