'use strict';
// sot-client against a small fake SOT: a node:http server whose answers each test sets.

const assert = require('node:assert/strict');
const http = require('node:http');
const { test } = require('node:test');

const { createSotClient } = require('../index.js');

// A fake SOT on a free port. `handle(req, res, body)` answers each request; `requests` records them.
async function fakeSot(handle) {
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      requests.push({ method: req.method, url: req.url, headers: req.headers, body });
      handle(req, res, body);
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const stop = () =>
    new Promise((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    });
  return { baseUrl, requests, stop };
}

const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

// A base URL nothing listens on: a fake started and stopped.
async function deadUrl() {
  const sot = await fakeSot(() => undefined);
  await sot.stop();
  return sot.baseUrl;
}

async function waitFor(condition) {
  const deadline = Date.now() + 5000;
  while (!condition() && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 10));
  return condition();
}

const OK = { state: 'OK', value: { text: 'hi' }, asOf: '2026-11-29T10:00:00.000Z' };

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

test('subscribe delivers events, reconnects after a drop, and sends the last id as Last-Event-ID', async () => {
  let connections = 0;
  const sot = await fakeSot((req, res) => {
    connections += 1;
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    if (connections === 1) {
      res.write('id: E~test.note=0\nevent: resync\ndata: {"topic":"test.note"}\n\n');
      res.write(': hb\n\n');
      res.write('id: E~test.note=1\nevent: change\ndata: {"topic":"test.note","seq":1,"payload":{"text":"a"}}\n\n');
      setTimeout(() => res.destroy(), 50);
    } else {
      res.write('id: E~test.note=2\nevent: change\ndata: {"topic":"test.note","seq":2,"payload":{"text":"b"}}\n\n');
    }
  });
  const events = [];
  const states = [];
  const client = createSotClient({ baseUrl: sot.baseUrl, appKey: 'k1' });
  const sub = client.subscribe(['test.note', 'test.other'], {
    onChange: (change) => events.push(['change', change]),
    onResync: (topic) => events.push(['resync', topic]),
    onState: (state) => states.push(state),
  });
  try {
    assert.ok(await waitFor(() => events.length === 3), 'three events within 5 s');
    assert.deepEqual(events, [
      ['resync', 'test.note'],
      ['change', { topic: 'test.note', seq: 1, payload: { text: 'a' } }],
      ['change', { topic: 'test.note', seq: 2, payload: { text: 'b' } }],
    ]);
    assert.deepEqual(states, ['live', 'reconnecting', 'live']);
    assert.equal(sot.requests[0].url, '/v1/stream?topics=test.note%2Ctest.other');
    assert.equal(sot.requests[0].headers.authorization, 'Bearer k1');
    assert.equal(sot.requests[0].headers['last-event-id'], undefined);
    assert.equal(sot.requests[1].headers['last-event-id'], 'E~test.note=1');
  } finally {
    sub.close();
    await sot.stop();
  }
});

test('subscribe keeps retrying a refused stream, and close stops it', async () => {
  const sot = await fakeSot((req, res) => json(res, 503, { state: 'NONE', reason: 'DB_UNAVAILABLE' }));
  const states = [];
  const client = createSotClient({ baseUrl: sot.baseUrl, appKey: 'k1' });
  const sub = client.subscribe(['test.note'], { onState: (state) => states.push(state) });
  try {
    assert.ok(await waitFor(() => sot.requests.length === 2), 'a second try within 5 s');
    assert.deepEqual(states, ['reconnecting']);
  } finally {
    sub.close();
  }
  const tries = sot.requests.length;
  await new Promise((resolve) => setTimeout(resolve, 2500));
  assert.equal(sot.requests.length, tries);
  await sot.stop();
});

test('a stream silent for staleAfterMs is dropped and reconnected with the cursor', async () => {
  const sot = await fakeSot((req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.flushHeaders();
    if (sot.requests.length === 1) {
      res.write('id: E~test.note=4\nevent: change\ndata: {"topic":"test.note","seq":4,"payload":null}\n\n');
    }
    // then silent, never closing
  });
  const states = [];
  const client = createSotClient({ baseUrl: sot.baseUrl, appKey: 'k1', staleAfterMs: 200 });
  const sub = client.subscribe(['test.note'], { onState: (state) => states.push(state) });
  try {
    assert.ok(await waitFor(() => states.length >= 3), 'a reconnect within 5 s');
    assert.deepEqual(states.slice(0, 3), ['live', 'reconnecting', 'live']);
    assert.equal(sot.requests[1].headers['last-event-id'], 'E~test.note=4');
  } finally {
    sub.close();
    await sot.stop();
  }
});

test('heartbeats keep a quiet stream live', async () => {
  const sot = await fakeSot((req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.flushHeaders();
    const beat = setInterval(() => res.write(': hb\n\n'), 50);
    res.on('close', () => clearInterval(beat));
  });
  const states = [];
  const client = createSotClient({ baseUrl: sot.baseUrl, appKey: 'k1', staleAfterMs: 200 });
  const sub = client.subscribe(['test.note'], { onState: (state) => states.push(state) });
  try {
    await new Promise((resolve) => setTimeout(resolve, 600));
    assert.deepEqual(states, ['live']);
    assert.equal(sot.requests.length, 1);
  } finally {
    sub.close();
    await sot.stop();
  }
});

test('a stream refused with 400, 401 or 403 reports refused with the status and waits the capped backoff', async () => {
  await Promise.all(
    [400, 401, 403].map(async (status) => {
      const sot = await fakeSot((req, res) => json(res, status, { error: 'no' }));
      const states = [];
      const client = createSotClient({ baseUrl: sot.baseUrl, appKey: 'k1' });
      const sub = client.subscribe(['test.note'], { onState: (...args) => states.push(args) });
      try {
        assert.ok(await waitFor(() => states.length === 1), `${status}: a state within 5 s`);
        // A short backoff would have retried after 1 s; the capped one waits 30 s.
        await new Promise((resolve) => setTimeout(resolve, 2500));
        assert.deepEqual(states, [['refused', status]]);
        assert.equal(sot.requests.length, 1, `${status}: no early retry`);
      } finally {
        sub.close();
        await sot.stop();
      }
    }),
  );
});

test('a stream whose headers never come is dropped by the watchdog and retried', async () => {
  const sot = await fakeSot(() => undefined); // takes the request, never answers
  const states = [];
  const client = createSotClient({ baseUrl: sot.baseUrl, appKey: 'k1', staleAfterMs: 200 });
  const sub = client.subscribe(['test.note'], { onState: (state) => states.push(state) });
  try {
    assert.ok(await waitFor(() => sot.requests.length === 2), 'a second try within 5 s');
    assert.deepEqual(states, ['reconnecting']);
  } finally {
    sub.close();
    await sot.stop();
  }
});

test('a network error is reconnecting, retried with the short backoff', async () => {
  const url = await deadUrl();
  let tries = 0;
  const fetchImpl = (...args) => {
    tries += 1;
    return fetch(...args);
  };
  const states = [];
  const client = createSotClient({ baseUrl: url, appKey: 'k1', fetchImpl });
  const sub = client.subscribe(['test.note'], { onState: (...args) => states.push(args) });
  try {
    assert.ok(await waitFor(() => tries === 2), 'a second try within 5 s');
    assert.deepEqual(states, [['reconnecting']]);
  } finally {
    sub.close();
  }
});
