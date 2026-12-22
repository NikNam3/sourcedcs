'use strict';
// get and send against the fake SOT.

const assert = require('node:assert/strict');
const { test } = require('node:test');

const { createSotClient } = require('../index.js');
const { fakeSot, json, deadUrl, OK } = require('./helpers.js');

test('get returns an OK answer and sends the app key', async () => {
  const sot = await fakeSot((req, res) => json(res, 200, OK));
  try {
    const client = createSotClient({ baseUrl: sot.baseUrl, appKey: 'k1' });
    assert.deepEqual(await client.get('test', 'note'), OK);
    assert.equal(sot.requests[0].url, '/v1/test/note');
    assert.equal(sot.requests[0].headers.authorization, 'Bearer k1');
  } finally {
    await sot.stop();
  }
});

test('get returns a NONE answer as it is', async () => {
  const sot = await fakeSot((req, res) => json(res, 200, { state: 'NONE', reason: 'NO_NOTE' }));
  try {
    const client = createSotClient({ baseUrl: sot.baseUrl, appKey: 'k1' });
    assert.deepEqual(await client.get('test', 'note'), { state: 'NONE', reason: 'NO_NOTE' });
  } finally {
    await sot.stop();
  }
});

test('after the server stops, get returns the remembered answer, old, with its original asOf', async () => {
  const sot = await fakeSot((req, res) => json(res, 200, OK));
  const client = createSotClient({ baseUrl: sot.baseUrl, appKey: 'k1' });
  await client.get('test', 'note');
  await sot.stop();
  assert.deepEqual(await client.get('test', 'note'), { ...OK, old: true });
});

test('a 5xx returns the remembered answer, old', async () => {
  let status = 200;
  const sot = await fakeSot((req, res) =>
    status === 200 ? json(res, 200, OK) : json(res, status, { state: 'NONE', reason: 'DB_UNAVAILABLE' }),
  );
  try {
    const client = createSotClient({ baseUrl: sot.baseUrl, appKey: 'k1' });
    await client.get('test', 'note');
    status = 503;
    assert.deepEqual(await client.get('test', 'note'), { ...OK, old: true });
    status = 500;
    assert.deepEqual(await client.get('test', 'note'), { ...OK, old: true });
  } finally {
    await sot.stop();
  }
});

test('a fresh client against a stopped server returns NONE UNREACHABLE', async () => {
  const client = createSotClient({ baseUrl: await deadUrl(), appKey: 'k1' });
  assert.deepEqual(await client.get('test', 'note'), { state: 'NONE', reason: 'UNREACHABLE' });
});

test('a 5xx with nothing remembered returns NONE UNREACHABLE', async () => {
  const sot = await fakeSot((req, res) => json(res, 503, { state: 'NONE', reason: 'DB_UNAVAILABLE' }));
  try {
    const client = createSotClient({ baseUrl: sot.baseUrl, appKey: 'k1' });
    assert.deepEqual(await client.get('test', 'note'), { state: 'NONE', reason: 'UNREACHABLE' });
  } finally {
    await sot.stop();
  }
});

test('a timeout returns the remembered answer, old', async () => {
  let hang = false;
  const sot = await fakeSot((req, res) => {
    if (!hang) json(res, 200, OK);
  });
  try {
    const client = createSotClient({ baseUrl: sot.baseUrl, appKey: 'k1', timeoutMs: 100 });
    await client.get('test', 'note');
    hang = true;
    assert.deepEqual(await client.get('test', 'note'), { ...OK, old: true });
  } finally {
    await sot.stop();
  }
});

test('401, 403 and 404 are answers, never a fallback to the remembered one', async () => {
  let status = 200;
  const sot = await fakeSot((req, res) => (status === 200 ? json(res, 200, OK) : json(res, status, { error: 'x' })));
  try {
    const client = createSotClient({ baseUrl: sot.baseUrl, appKey: 'k1' });
    await client.get('test', 'note');
    for (const [code, reason] of [
      [401, 'UNAUTHORIZED'],
      [403, 'FORBIDDEN'],
      [404, 'UNKNOWN_ITEM'],
    ]) {
      status = code;
      assert.deepEqual(await client.get('test', 'note'), { state: 'NONE', reason });
    }
  } finally {
    await sot.stop();
  }
});

test('a malformed 200 is NONE BAD_RESPONSE, never a fallback', async () => {
  let body = null;
  const sot = await fakeSot((req, res) => {
    if (body === null) return json(res, 200, OK);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(body);
  });
  try {
    const client = createSotClient({ baseUrl: sot.baseUrl, appKey: 'k1' });
    await client.get('test', 'note');
    for (const bad of ['not json', '{"state":"OK"}', '{"state":"NONE"}', '{"state":"MAYBE"}', '[]', 'null']) {
      body = bad;
      assert.deepEqual(await client.get('test', 'note'), { state: 'NONE', reason: 'BAD_RESPONSE' }, bad);
    }
  } finally {
    await sot.stop();
  }
});

test('send posts the body and the actor, and returns the seq', async () => {
  const sot = await fakeSot((req, res) => json(res, 200, { seq: 7 }));
  try {
    const client = createSotClient({ baseUrl: sot.baseUrl, appKey: 'k1' });
    const result = await client.send('test', 'note', { text: 'hi' }, { sub: 'u1', name: 'Viper' });
    assert.deepEqual(result, { ok: true, seq: 7 });
    const [req] = sot.requests;
    assert.equal(req.method, 'POST');
    assert.equal(req.url, '/v1/test/note');
    assert.equal(req.headers.authorization, 'Bearer k1');
    assert.equal(req.headers['content-type'], 'application/json');
    assert.deepEqual(JSON.parse(req.body), { text: 'hi' });
    assert.deepEqual(JSON.parse(req.headers['x-sot-actor']), { sub: 'u1', name: 'Viper' });
  } finally {
    await sot.stop();
  }
});

test('send returns the result the SOT answers with', async () => {
  const sot = await fakeSot((req, res) => json(res, 200, { seq: 3, result: { id: 12 } }));
  try {
    const client = createSotClient({ baseUrl: sot.baseUrl, appKey: 'k1' });
    assert.deepEqual(await client.send('test', 'note', { text: 'hi' }), { ok: true, seq: 3, result: { id: 12 } });
  } finally {
    await sot.stop();
  }
});

test('send returns ok false with the status and error on a 404 or 409 refusal', async () => {
  let status = 409;
  const sot = await fakeSot((req, res) => json(res, status, { error: 'refused here' }));
  try {
    const client = createSotClient({ baseUrl: sot.baseUrl, appKey: 'k1' });
    assert.deepEqual(await client.send('test', 'note', {}), { ok: false, status: 409, error: 'refused here' });
    status = 404;
    assert.deepEqual(await client.send('test', 'note', {}), { ok: false, status: 404, error: 'refused here' });
  } finally {
    await sot.stop();
  }
});

test('send keeps the SOT\'s detail on a 400', async () => {
  const sot = await fakeSot((req, res) => json(res, 400, { error: 'invalid body', detail: 'altitudeFt must be a whole number' }));
  try {
    const client = createSotClient({ baseUrl: sot.baseUrl, appKey: 'k1' });
    assert.deepEqual(await client.send('test', 'note', {}), {
      ok: false,
      status: 400,
      error: 'invalid body',
      detail: 'altitudeFt must be a whole number',
    });
  } finally {
    await sot.stop();
  }
});

test('send keeps the conflict of a 409 when it is an object', async () => {
  let conflict = { id: 7, callsigns: ['VIPER 1'] };
  const sot = await fakeSot((req, res) => json(res, 409, { error: 'Already booked', conflict }));
  try {
    const client = createSotClient({ baseUrl: sot.baseUrl, appKey: 'k1' });
    const refused = { ok: false, status: 409, error: 'Already booked' };
    assert.deepEqual(await client.send('test', 'note', {}), { ...refused, conflict });
    for (conflict of ['text', null, [1]]) assert.deepEqual(await client.send('test', 'note', {}), refused);
  } finally {
    await sot.stop();
  }
});

test('send without an actor sends no actor header', async () => {
  const sot = await fakeSot((req, res) => json(res, 200, { seq: 1 }));
  try {
    const client = createSotClient({ baseUrl: sot.baseUrl, appKey: 'k1' });
    await client.send('test', 'note', { text: 'hi' });
    assert.equal(sot.requests[0].headers['x-sot-actor'], undefined);
  } finally {
    await sot.stop();
  }
});

test('send returns ok false with the status and error on a 403', async () => {
  const sot = await fakeSot((req, res) => json(res, 403, { error: 'not a sender' }));
  try {
    const client = createSotClient({ baseUrl: sot.baseUrl, appKey: 'k1' });
    assert.deepEqual(await client.send('test', 'note', { text: 'hi' }), {
      ok: false,
      status: 403,
      error: 'not a sender',
    });
  } finally {
    await sot.stop();
  }
});

test('send to a stopped server returns ok false, status 0', async () => {
  const client = createSotClient({ baseUrl: await deadUrl(), appKey: 'k1' });
  assert.deepEqual(await client.send('test', 'note', { text: 'hi' }), {
    ok: false,
    status: 0,
    error: 'unreachable',
  });
});

test('a NONE answer forgets the remembered OK', async () => {
  let body = OK;
  const sot = await fakeSot((req, res) => json(res, 200, body));
  const client = createSotClient({ baseUrl: sot.baseUrl, appKey: 'k1' });
  await client.get('test', 'note');
  body = { state: 'NONE', reason: 'NO_NOTE' };
  assert.deepEqual(await client.get('test', 'note'), body);
  await sot.stop();
  assert.deepEqual(await client.get('test', 'note'), { state: 'NONE', reason: 'UNREACHABLE' });
});

test('a 401, 403 or 404 forgets the remembered OK', async () => {
  for (const code of [401, 403, 404]) {
    let status = 200;
    const sot = await fakeSot((req, res) => (status === 200 ? json(res, 200, OK) : json(res, status, { error: 'x' })));
    const client = createSotClient({ baseUrl: sot.baseUrl, appKey: 'k1' });
    await client.get('test', 'note');
    status = code;
    await client.get('test', 'note');
    await sot.stop();
    assert.deepEqual(await client.get('test', 'note'), { state: 'NONE', reason: 'UNREACHABLE' }, String(code));
  }
});

test('a 200 body that breaks off while read is an outage, not BAD_RESPONSE', async () => {
  let broken = false;
  const sot = await fakeSot((req, res) => {
    if (!broken) return json(res, 200, OK);
    res.writeHead(200, { 'content-type': 'application/json', 'content-length': '500' });
    res.write('{"state":"OK","va');
    setTimeout(() => res.destroy(), 20);
  });
  try {
    const client = createSotClient({ baseUrl: sot.baseUrl, appKey: 'k1' });
    await client.get('test', 'note');
    broken = true;
    assert.deepEqual(await client.get('test', 'note'), { ...OK, old: true });
  } finally {
    await sot.stop();
  }
});

test('a 200 body that stalls past the timeout is an outage', async () => {
  let stall = false;
  const sot = await fakeSot((req, res) => {
    if (!stall) return json(res, 200, OK);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.write('{"state":');
  });
  try {
    const client = createSotClient({ baseUrl: sot.baseUrl, appKey: 'k1', timeoutMs: 200 });
    await client.get('test', 'note');
    stall = true;
    assert.deepEqual(await client.get('test', 'note'), { ...OK, old: true });
  } finally {
    await sot.stop();
  }
});

test('a 503 NOT_CONFIGURED is NONE NOT_CONFIGURED, never a fallback, and forgets the remembered answer', async () => {
  let reason = null;
  const sot = await fakeSot((req, res) =>
    reason === null ? json(res, 200, OK) : json(res, 503, { state: 'NONE', reason }),
  );
  try {
    const client = createSotClient({ baseUrl: sot.baseUrl, appKey: 'k1' });
    assert.deepEqual(await client.get('test', 'note'), OK);
    reason = 'NOT_CONFIGURED';
    assert.deepEqual(await client.get('test', 'note'), { state: 'NONE', reason: 'NOT_CONFIGURED' });
    // Forgotten: an outage now has nothing to fall back to.
    reason = 'DB_UNAVAILABLE';
    assert.deepEqual(await client.get('test', 'note'), { state: 'NONE', reason: 'UNREACHABLE' });
  } finally {
    await sot.stop();
  }
});
