'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { route, take, refuse } = require('../http-answers');

/* Runs one handler behind a real express app and gives {status, body, asOf}. */
async function answerOf(handler) {
  const app = express();
  app.get('/', handler);
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => res.status(500).json({ error: err.message }));
  const server = await new Promise(r => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  try {
    const res = await fetch('http://127.0.0.1:' + server.address().port + '/');
    return { status: res.status, body: await res.json(), asOf: res.headers.get('x-sot-as-of') };
  } finally { server.closeAllConnections(); server.close(); }
}

const ASOF = '2026-12-01T10:00:00.000Z';
const taking = (answer, opts) => answerOf((_req, res) => {
  const value = take(res, answer, 'events', opts);
  if (value !== undefined) res.json({ value });
});
const refusing = (sent) => answerOf((_req, res) => refuse(res, sent, 'events'));

test('route(): a rejected handler answers 500 through the error handler', async () => {
  const r = await answerOf(route(async () => { throw new Error('boom'); }));
  assert.deepEqual([r.status, r.body], [500, { error: 'boom' }]);
});

test('take: a fresh value comes without the as-of header; a null value is a value', async () => {
  const r = await taking({ state: 'OK', value: [1], asOf: ASOF, old: false });
  assert.deepEqual(r, { status: 200, body: { value: [1] }, asOf: null });
  assert.deepEqual((await taking({ state: 'OK', value: null, asOf: ASOF })).body, { value: null });
});

test('take: an old value is served with its time, but refused where a fresh one is needed', async () => {
  const old = { state: 'OK', value: [1], asOf: ASOF, old: true };
  assert.deepEqual(await taking(old), { status: 200, body: { value: [1] }, asOf: ASOF });
  const fresh = await taking(old, { fresh: true });
  assert.deepEqual([fresh.status, fresh.body], [503, { error: 'events unavailable' }]);
});

test('take: no answer is 503', async () => {
  const r = await taking({ state: 'NONE', reason: 'UNREACHABLE' });
  assert.deepEqual([r.status, r.body], [503, { error: 'events unavailable' }]);
});

test('refuse: 400, 404, 409 and 500 pass, a detail wins over the error', async () => {
  for (const status of [400, 404, 409, 500]) {
    const r = await refusing({ ok: false, status, error: 'why' });
    assert.deepEqual([r.status, r.body], [status, { error: 'why' }]);
  }
  assert.deepEqual((await refusing({ ok: false, status: 400, error: 'invalid body', detail: 'name is empty' })).body, { error: 'name is empty' });
});

test('refuse: unreachable and a refused app key are 503', async () => {
  for (const status of [0, 401, 403]) {
    const r = await refusing({ ok: false, status, error: 'x' });
    assert.deepEqual([r.status, r.body], [503, { error: 'events unavailable' }]);
  }
});
