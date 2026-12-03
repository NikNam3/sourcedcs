import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import crcLog from '../src/log.js';
import { withPaths, APP_PATHS } from './helpers/with-paths.mjs';
import { airspaceFile } from './helpers/airspace-file.mjs';

// GET /api/refdata/v1/aircraft-types.json: crc-sync's config/aircraft-types.json labels for crc-desktop (the path keeps its name), behind the same auth as
// /api/client-config, with an ETag. Same temp-dir setup as client-config.test.mjs.
const paths = withPaths('refdata-route-', APP_PATHS, { stateDir: true, shippedConfig: true, extraEnv: { CRCSYNC_TEST_RESET: undefined } }).apply();
fs.writeFileSync(paths.env.CRCSYNC_EFSP_AIRSPACES_PATH, airspaceFile({ fallbackFacility: 'CENTER', theaters: {} }));

const { createApp } = await import('../src/app.js');

const jwt = 'x.' + Buffer.from(JSON.stringify({ name: 'ctrl' })).toString('base64url') + '.y';
const auth = { Authorization: 'Bearer ' + jwt };

async function withServer(fn) {
  const grpcClient = Object.assign(new EventEmitter(), { getWeather: () => ({}) });
  const app = createApp({ grpcClient, srsClient: new EventEmitter(), env: paths.env });
  const srv = await new Promise((r) => { const s = app.http.listen(0, '127.0.0.1', () => r(s)); });
  try { return await fn(`http://127.0.0.1:${srv.address().port}`); } finally { srv.close(); }
}

test('refdata route: needs a token', async (t) => {
  { const cap = crcLog.capture(); t.after(() => cap.stop()); }
  await withServer(async (base) => {
    assert.equal((await fetch(base + '/api/refdata/v1/aircraft-types.json')).status, 401);
  });
});

test('refdata route: serves config/aircraft-types.json with an ETag, 304 when it matches', async (t) => {
  { const cap = crcLog.capture(); t.after(() => cap.stop()); }
  await withServer(async (base) => {
    const res = await fetch(base + '/api/refdata/v1/aircraft-types.json', { headers: auth });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /^application\/json/);
    assert.equal(res.headers.get('cache-control'), 'no-cache');
    const etag = res.headers.get('etag');
    assert.match(etag, /^"[0-9a-f]+"$/);
    assert.deepEqual(await res.json(), JSON.parse(fs.readFileSync(new URL('../config/aircraft-types.json', import.meta.url), 'utf8')));

    const again = await fetch(base + '/api/refdata/v1/aircraft-types.json', { headers: { ...auth, 'If-None-Match': etag } });
    assert.equal(again.status, 304);
    assert.equal(again.headers.get('etag'), etag);
  });
});

test('refdata route: a whitelist of one, no other refdata file', async (t) => {
  { const cap = crcLog.capture(); t.after(() => cap.stop()); }
  await withServer(async (base) => {
    for (const p of ['carrier-types.json', 'naval-types.json', 'theaters.json', '../package.json', '%2e%2e/package.json']) {
      assert.equal((await fetch(base + '/api/refdata/v1/' + p, { headers: auth })).status, 404, p);
    }
  });
});
