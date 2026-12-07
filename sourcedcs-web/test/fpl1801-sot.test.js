'use strict';
/* DD1801 flight plans live in the SOT (docs/wip/DES-SSOT-P04.md section 5.2): the
   routes send and read through sot-client, here a scripted fake SOT. */
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const store = require('../store');
const sot = require('../sot');
const { tokens } = require('./helpers-routes');
const { createFakeSot, invalidBody } = require('./helpers/fake-sot');

const ASOF = '2026-11-30T12:34:00.000Z';
const plan = (id, sub, aircraftId) => ({
  id, aircraftId, depAerodrome: 'OLKA', destAerodrome: 'OLBA', status: 'submitted',
  submittedAt: '2026-11-30T10:00:00.000Z', submittedBy: { sub, name: sub },
});
const okList = (plans) => () => ({ state: 'OK', value: plans, asOf: ASOF });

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

const filing = { aircraftId: 'viper11', depAerodrome: 'OLKA', destAerodrome: 'OLBA', fplMessage: '(FPL-VIPER11)' };

test('file: sends op file with the filer, answers 201 with the plan from a fresh get', async () => {
  const { call, stop, fake } = await boot();
  try {
    fake.handle({
      send: () => ({ ok: true, seq: 7, result: { id: 12 } }),
      get: okList([plan(11, 'u-other', 'COLT21'), plan(12, 'u-member', 'VIPER11')]),
    });
    const r = await call('POST', '/fpl1801', tokens.member, filing);
    assert.equal(r.status, 201);
    assert.equal(r.body.id, 12);
    assert.equal(r.body.aircraftId, 'VIPER11');
    assert.equal(fake.sends.length, 1);
    const s = fake.sends[0];
    assert.deepEqual([s.domain, s.item, s.body.op], ['flight-plans', 'dd1801', 'file']);
    assert.equal(s.body.plan.aircraftId, 'viper11');
    assert.deepEqual(s.body.plan.submittedBy, { sub: 'u-member', name: 'Member' });
    assert.deepEqual(s.actor, { sub: 'u-member', name: 'Member' });
  } finally { stop(); }
});

test('file: a duplicate callsign is the SOT\'s 409, passed through', async () => {
  const { call, stop, fake } = await boot();
  try {
    fake.handle({ send: () => ({ ok: false, status: 409, error: 'An active flight plan already exists for callsign VIPER11' }) });
    const r = await call('POST', '/fpl1801', tokens.member, filing);
    assert.equal(r.status, 409);
    assert.match(r.body.error, /already exists/);
  } finally { stop(); }
});

test('file: the SOT\'s 400 passes through', async () => {
  const { call, stop, fake } = await boot();
  try {
    fake.handle({ send: () => invalidBody('Field 13 (Departure Aerodrome) is required.') });
    const r = await call('POST', '/fpl1801', tokens.member, { aircraftId: 'X' });
    assert.equal(r.status, 400);
    assert.equal(r.body.error, 'Field 13 (Departure Aerodrome) is required.');
  } finally { stop(); }
});

test('SOT down: POST is 503, GET shows the last answer as OLD with its asOf', async () => {
  const { call, stop, fake } = await boot();
  try {
    fake.handle({ get: okList([plan(1, 'u-member', 'VIPER11'), plan(2, 'u-other', 'COLT21')]) });
    const first = await call('GET', '/fpl1801', tokens.member);
    assert.equal(first.status, 200);
    assert.equal(first.body.state, 'OK');
    fake.setDown(true);
    const post = await call('POST', '/fpl1801', tokens.member, filing);
    assert.equal(post.status, 503);
    assert.equal(post.body.error, 'flight plans unavailable');
    const r = await call('GET', '/fpl1801', tokens.member);
    assert.equal(r.status, 200);
    assert.equal(r.body.state, 'OLD');
    assert.equal(r.body.asOf, ASOF);
    assert.deepEqual(r.body.plans.map(p => p.id), [1]);
  } finally { stop(); }
});

test('GET: NONE is 503; an admin sees every plan, a member only their own', async () => {
  const { call, stop, fake } = await boot();
  try {
    fake.setDown(true);
    const none = await call('GET', '/fpl1801', tokens.member);
    assert.equal(none.status, 503);
    assert.equal(none.body.error, 'flight plans unavailable');
    fake.setDown(false);
    fake.handle({ get: okList([plan(1, 'u-member', 'VIPER11'), plan(2, 'u-other', 'COLT21')]) });
    const admin = await call('GET', '/fpl1801', tokens.admin);
    assert.deepEqual(admin.body.plans.map(p => p.id), [1, 2]);
    const member = await call('GET', '/fpl1801', tokens.member);
    assert.deepEqual(member.body, { plans: [plan(1, 'u-member', 'VIPER11')], state: 'OK', asOf: ASOF });
  } finally { stop(); }
});

test('no SOT configured: POST and GET are 503', async () => {
  const { call, stop } = await boot();
  try {
    sot.setSotForTest(null);
    assert.equal((await call('POST', '/fpl1801', tokens.member, filing)).status, 503);
    assert.equal((await call('GET', '/fpl1801', tokens.member)).status, 503);
  } finally { stop(); }
});

test('DELETE: a non-owner is 403 and nothing is sent', async () => {
  const { call, stop, fake } = await boot();
  try {
    fake.handle({ get: okList([plan(5, 'u-member', 'VIPER11')]) });
    const r = await call('DELETE', '/fpl1801/5', tokens.member2);
    assert.equal(r.status, 403);
    assert.equal(fake.sends.length, 0);
  } finally { stop(); }
});

test('DELETE: the owner sends op delete; the SOT\'s 404 passes through', async () => {
  const { call, stop, fake } = await boot();
  try {
    fake.handle({ get: okList([plan(5, 'u-member', 'VIPER11')]), send: () => ({ ok: true, seq: 3 }) });
    const r = await call('DELETE', '/fpl1801/5', tokens.member);
    assert.equal(r.status, 200);
    assert.deepEqual(fake.sends[0].body, { op: 'delete', id: 5 });
    assert.deepEqual(fake.sends[0].actor, { sub: 'u-member', name: 'Member' });
    fake.handle({ send: () => ({ ok: false, status: 404, error: 'no such plan' }) });
    const gone = await call('DELETE', '/fpl1801/5', tokens.admin);
    assert.equal(gone.status, 404);
  } finally { stop(); }
});

test('DELETE: the SOT\'s 409 for an active plan passes through', async () => {
  const { call, stop, fake } = await boot();
  try {
    fake.handle({
      get: okList([plan(5, 'u-member', 'VIPER11')]),
      send: () => ({ ok: false, status: 409, error: 'plan is active' }),
    });
    const r = await call('DELETE', '/fpl1801/5', tokens.member);
    assert.equal(r.status, 409);
    assert.equal(r.body.error, 'plan is active');
  } finally { stop(); }
});

test('the service routes crc-sync used are gone', async () => {
  const { call, stop, fake } = await boot();
  try {
    fake.handle({ get: okList([plan(1, 'u-member', 'VIPER11')]) });
    assert.equal((await call('GET', '/fpl1801/by-callsign/VIPER11')).status, 404);
    assert.equal((await call('GET', '/fpl1801/service/all')).status, 404);
  } finally { stop(); }
});

test('file: a plan the re-read does not find answers only its id and callsign', async () => {
  const { call, stop, fake } = await boot();
  try {
    fake.handle({ send: () => ({ ok: true, seq: 8, result: { id: 13 } }), get: okList([]) });
    const r = await call('POST', '/fpl1801', tokens.member, filing);
    assert.equal(r.status, 201);
    assert.deepEqual(r.body, { id: 13, aircraftId: 'viper11' });
  } finally { stop(); }
});

test('DELETE: while the list is old it is 503 and nothing is sent', async () => {
  const { call, stop, fake } = await boot();
  try {
    fake.handle({ get: okList([plan(5, 'u-other', 'VIPER11')]) });
    await call('GET', '/fpl1801', tokens.member);
    fake.setDown(true);
    const r = await call('DELETE', '/fpl1801/5', tokens.member);
    assert.equal(r.status, 503);
    assert.equal(r.body.error, 'flight plans unavailable');
    assert.equal(fake.sends.length, 0);
  } finally { stop(); }
});
