'use strict';
// QAC D-11 / D-3: every crc-sync proxy route of app/server.js still reaches the same
// upstream path with the same headers and error handling, and the MapTiler key comes
// from one place. Spawns the real server against a fake crc-sync.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { resolveProxyPath } = require('../app/proxy-routes');

const freePort = () => new Promise((res) => {
  const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => res(p)); });
});
const request = (port, method, url, { headers = {}, body } = {}) => new Promise((resolve, reject) => {
  const r = http.request({ port, host: '127.0.0.1', method, path: url, headers }, (res) => {
    let data = ''; res.on('data', (d) => { data += d; });
    res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
  });
  r.on('error', reject);
  r.end(body);
});

// [method, url, expected upstream path or null (not proxied)]
const CASES = [
  ['POST', '/api/ws-ticket', '/api/ws-ticket'],
  ['GET', '/api/client-config', '/api/client-config'],
  ['POST', '/api/client-config', null],
  ['GET', '/api/ws-ticket', null],
  ['POST', '/api/atis-transmit', null], // crc-sync transmits the ATIS itself (its docs/adr/0189)
  ['GET', '/api/srs-clients', '/api/srs-clients'],
  ['GET', '/api/srs-clients?x=1', null],
  ['GET', '/api/apt-weather?icao=OJAI', null], // the weather comes with the airport-state message
  ['GET', '/api/magnetic/to-true?mag=90&lat=1&lon=2', '/api/magnetic/to-true?mag=90&lat=1&lon=2'],
  ['GET', '/api/flight-plan-lookup/ABC12', '/api/flight-plan-lookup/ABC12'],
  ['GET', '/api/flight-plan-list', null], // the OPS card queue is gone (crc-sync DES-V26 §3)
  ['GET', '/api/stereo-routes', null], // the stereo routes ride the snapshot (crc-sync DES-STEREO §6)
  ['GET', '/api/efsp/metrics', '/api/efsp/metrics'],
  ['GET', '/api/efsp/metrics?window=5', '/api/efsp/metrics?window=5'],
  ['GET', '/api/efsp/metricsX', null],
  ['GET', '/api/efsp/traffic-count', '/api/efsp/traffic-count'],
  ['GET', '/api/efsp/traffic-count?w=1', '/api/efsp/traffic-count?w=1'],
  ['GET', '/api/terrain/grid', '/api/terrain/grid'],
  ['GET', '/api/terrain/status', '/api/terrain/status'],
  ['POST', '/api/terrain/grid', null],
  ['GET', '/api/terrain/grid?x=1', null],
  ['GET', '/api/refdata/v1/aircraft-types.json', '/api/refdata/v1/aircraft-types.json'],
  ['POST', '/api/refdata/v1/aircraft-types.json', null],
  ['GET', '/api/refdata/v1/aircraft-types.json?x=1', null],
  ['GET', '/api/refdata/v1/carrier-types.json', null],
  ['GET', '/data/aircraft-types.json', null],
  ['GET', '/api/other', null],
];

test('resolveProxyPath: the route table matches the old if-chain', () => {
  for (const [method, url, expected] of CASES) assert.equal(resolveProxyPath(url, method), expected, `${method} ${url}`);
});

test('server.js proxies each route upstream with the same headers; 502 when crc-sync is down', async (t) => {
  const seen = [];
  const upstream = http.createServer((req, res) => {
    let body = ''; req.on('data', (d) => { body += d; });
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, auth: req.headers.authorization, ct: req.headers['content-type'], body, ae: req.headers['accept-encoding'], inm: req.headers['if-none-match'] });
      res.writeHead(201, { 'Content-Type': 'text/x-up', ...(req.url === '/api/terrain/grid' ? { ETag: '"t"', 'Cache-Control': 'no-cache', 'X-Other': 'dropped' } : {}) });
      res.end('up:' + req.url);
    });
  });
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r));
  const upPort = upstream.address().port;
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(__dirname, '../app/server.js')], {
    env: { ...process.env, WS_PORT: String(port), CRCSYNC_URL: `ws://127.0.0.1:${upPort}` },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  t.after(() => { child.kill(); upstream.close(); });
  await new Promise((r) => child.stdout.on('data', (d) => { if (String(d).includes('[crc]')) r(); }));

  for (const [method, url, expected] of CASES.filter((c) => c[2] !== null)) {
    seen.length = 0;
    const res = await request(port, method, url, {
      headers: { Authorization: 'Bearer tok', 'Content-Type': 'text/plain' }, body: method === 'POST' ? '{"a":1}' : undefined,
    });
    assert.equal(res.status, 201, `${method} ${url}`);
    assert.equal(res.headers['content-type'], 'text/x-up');
    assert.equal(res.body, 'up:' + expected);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].method, method);
    assert.equal(seen[0].url, expected);
    assert.equal(seen[0].auth, 'Bearer tok');
    assert.equal(seen[0].ct, 'application/json');   // forced, not the client's
    assert.equal(seen[0].body, method === 'POST' ? '{"a":1}' : '');
  }
  // The terrain grid (crc-sync docs/adr/0133): compression and the conditional request pass through, and its ETag back.
  seen.length = 0;
  const grid = await request(port, 'GET', '/api/terrain/grid', { headers: { 'Accept-Encoding': 'gzip', 'If-None-Match': '"t"' } });
  assert.equal(seen[0].ae, 'gzip');
  assert.equal(seen[0].inm, '"t"');
  assert.equal(grid.headers.etag, '"t"');
  assert.equal(grid.headers['cache-control'], 'no-cache');
  assert.equal(grid.headers['x-other'], undefined, 'only the named headers are relayed');

  // No Authorization header in -> none out.
  seen.length = 0;
  await request(port, 'GET', '/api/srs-clients');
  assert.equal(seen[0].auth, undefined);

  // Unproxied URLs never reach crc-sync.
  seen.length = 0;
  for (const [method, url] of CASES.filter((c) => c[2] === null)) {
    const res = await request(port, method, url);
    assert.equal(res.status, 404, `${method} ${url}`);
  }
  assert.equal(seen.length, 0);

  // MAPKEY: the client holds no key. config.js has none, and the style is served as it is, with no key=.
  const cfg = await request(port, 'GET', '/js/config.js');
  assert.ok(!/MAPTILER/i.test(cfg.body));
  const style = await request(port, 'GET', '/crc-desktop-scope-style.json');
  assert.equal(style.status, 200);
  assert.ok(!style.body.includes('key='));
  assert.ok(!style.body.includes('__MAPTILER_KEY__'));

  // crc-sync unreachable: 502 with the same JSON body.
  await new Promise((r) => upstream.close(r));
  const down = await request(port, 'GET', '/api/srs-clients');
  assert.equal(down.status, 502);
  assert.deepEqual(JSON.parse(down.body), { error: 'crc-sync unreachable' });
});
