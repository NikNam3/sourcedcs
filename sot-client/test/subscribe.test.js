'use strict';
// subscribe against the fake SOT: the stream, its reconnects and its handlers.

const assert = require('node:assert/strict');
const { test } = require('node:test');

const { createSotClient } = require('../index.js');
const { fakeSot, json, deadUrl, waitFor } = require('./helpers.js');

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

test('a 503 stream is reconnecting and retried, and close stops the retries', async () => {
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

test('a stream refused with 400, 401, 403 or 503 NOT_CONFIGURED reports refused and waits the capped backoff', async () => {
  const notConfigured = { state: 'NONE', reason: 'NOT_CONFIGURED' };
  await Promise.all(
    [400, 401, 403, 503].map(async (status) => {
      const sot = await fakeSot((req, res) => json(res, status, status === 503 ? notConfigured : { error: 'no' }));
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

// A stream fake that writes the given SSE text once, then holds the connection open.

async function streamOnce(text) {
  return fakeSot((req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    if (req.headers['last-event-id'] === undefined) res.write(text);
    else res.flushHeaders();
  });
}

test('a throwing onChange is reported through onError, and later events still arrive', async () => {
  const sot = await streamOnce(
    'id: E~t=1\nevent: change\ndata: {"topic":"t","seq":1,"payload":{"secret":"s"}}\n\n' +
      'id: E~t=2\nevent: change\ndata: {"topic":"t","seq":2,"payload":null}\n\n',
  );
  const seen = [];
  const errors = [];
  const client = createSotClient({ baseUrl: sot.baseUrl, appKey: 'k1' });
  const sub = client.subscribe(['test.t'], {
    onChange: (change) => {
      seen.push(change.seq);
      if (change.seq === 1) throw new Error('boom');
    },
    onError: (error, context) => errors.push([error.message, context]),
  });
  try {
    assert.ok(await waitFor(() => seen.length === 2), 'both changes within 5 s');
    assert.deepEqual(errors, [['boom', { handler: 'onChange', event: 'change', topic: 't', seq: 1 }]]);
  } finally {
    sub.close();
    await sot.stop();
  }
});

test('the default onError logs the event, topic and seq, never the payload', async (t) => {
  const logged = [];
  t.mock.method(console, 'error', (...args) => logged.push(args.join(' ')));
  const sot = await streamOnce('id: E~t=1\nevent: change\ndata: {"topic":"t","seq":1,"payload":"secret"}\n\n');
  const client = createSotClient({ baseUrl: sot.baseUrl, appKey: 'k1' });
  const sub = client.subscribe(['test.t'], {
    onChange: () => {
      throw new Error('boom');
    },
  });
  try {
    assert.ok(await waitFor(() => logged.length === 1), 'one log line within 5 s');
    assert.match(logged[0], /"topic":"t"/);
    assert.match(logged[0], /"seq":1/);
    assert.doesNotMatch(logged[0], /secret/);
  } finally {
    sub.close();
    await sot.stop();
  }
});

test('a throwing onState does not kill the subscription', async () => {
  const sot = await streamOnce('id: E~t=1\nevent: change\ndata: {"topic":"t","seq":1,"payload":null}\n\n');
  const seen = [];
  const errors = [];
  const client = createSotClient({ baseUrl: sot.baseUrl, appKey: 'k1' });
  const sub = client.subscribe(['test.t'], {
    onState: () => {
      throw new Error('state boom');
    },
    onChange: (change) => seen.push(change.seq),
    onError: (error, context) => errors.push([error.message, context]),
  });
  try {
    assert.ok(await waitFor(() => seen.length === 1), 'the change within 5 s');
    assert.deepEqual(errors, [['state boom', { handler: 'onState', state: 'live' }]]);
  } finally {
    sub.close();
    await sot.stop();
  }
});

test('malformed event data is reported and skipped, not fatal', async () => {
  const sot = await streamOnce(
    'id: E~t=1\nevent: change\ndata: null\n\n' +
      'id: E~t=2\nevent: change\ndata: {"topic":"t","seq":"2"}\n\n' +
      'id: E~t=3\nevent: resync\ndata: not json\n\n' +
      'id: E~t=4\nevent: change\ndata: {"topic":"t","seq":4,"payload":null}\n\n',
  );
  const seen = [];
  const errors = [];
  const client = createSotClient({ baseUrl: sot.baseUrl, appKey: 'k1' });
  const sub = client.subscribe(['test.t'], {
    onChange: (change) => seen.push(change.seq),
    onError: (error, context) => errors.push(context),
  });
  try {
    assert.ok(await waitFor(() => seen.length === 1), 'the good change within 5 s');
    assert.deepEqual(seen, [4]);
    assert.deepEqual(errors, [{ event: 'change' }, { event: 'change', topic: 't' }, { event: 'resync' }]);
  } finally {
    sub.close();
    await sot.stop();
  }
});

test('a stream that is accepted and dropped at once backs off', async () => {
  const at = [];
  const sot = await fakeSot((req, res) => {
    at.push(Date.now());
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end();
  });
  const client = createSotClient({ baseUrl: sot.baseUrl, appKey: 'k1' });
  const sub = client.subscribe(['test.t'], {});
  try {
    assert.ok(await waitFor(() => at.length === 3), 'three tries within 5 s');
    assert.ok(at[2] - at[1] >= 1800, `the second wait doubled: ${String(at[2] - at[1])} ms`);
  } finally {
    sub.close();
    await sot.stop();
  }
});

test('subscribe throws at once for an empty list or a topic that is not <domain>.<item> of names', () => {
  let fetched = 0;
  const fetchImpl = () => {
    fetched += 1;
    return Promise.reject(new Error('never'));
  };
  const client = createSotClient({ baseUrl: 'http://127.0.0.1:1', appKey: 'k1', fetchImpl });
  assert.throws(() => client.subscribe([]), TypeError);
  assert.throws(() => client.subscribe('test.note'), TypeError);
  for (const bad of [
    't',
    'a.b.c',
    'Test.note',
    'test.',
    '.note',
    'te~st.note',
    'test.no,te',
    'test.no=te',
    'a--b.c',
    1,
  ]) {
    assert.throws(() => client.subscribe(['test.note', bad]), TypeError, String(bad));
  }
  assert.equal(fetched, 0);
  client.subscribe(['flight-plans.dd1801']).close();
});
