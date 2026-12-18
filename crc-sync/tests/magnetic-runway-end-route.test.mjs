// GET /api/magnetic/to-true with `runwayEnd` (src/app/http-routes.js): a runway end a facility file has answers its
// surveyed true heading, not its number converted as magnetic (APRT's centerline; Incirlik's 05 is 052.7 true). Any
// other end is converted as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import crcLog from '../src/log.js';
import { withPaths, APP_PATHS } from './helpers/with-paths.mjs';

const paths = withPaths('rwy-true-', APP_PATHS, { stateDir: true, shippedConfig: true, extraEnv: { CRCSYNC_TEST_RESET: undefined } }).apply();
const { createApp } = await import('../src/app.js');

async function boot(t) {
  { const cap = crcLog.capture(); t.after(() => cap.stop()); }
  const sot = { get: async () => ({ state: 'NONE', reason: 'NO_VALUE' }), subscribe: () => ({ close() {} }) };
  const grpcClient = Object.assign(new EventEmitter(), { getWeather: () => ({}), evalLua: async () => null, getAptWeather: async () => ({}) });
  const app = createApp({ grpcClient, srsClient: new EventEmitter(), sot, env: { ...paths.env } });
  const srv = await new Promise((r) => { const s = app.http.listen(0, '127.0.0.1', () => r(s)); });
  t.after(() => srv.close());
  const jwt = 'x.' + Buffer.from(JSON.stringify({ name: 'ctrl' })).toString('base64url') + '.y';
  return async (p) => {
    const res = await fetch(`http://127.0.0.1:${srv.address().port}${p}`, { headers: { Authorization: 'Bearer ' + jwt } });
    return { status: res.status, body: await res.json() };
  };
}

test('a runway end a facility file has answers its true heading; another is converted', async (t) => {
  const get = await boot(t);
  const at = 'magDeg=50&lat=37&lon=35.43';
  const known = await get(`/api/magnetic/to-true?${at}&runwayEnd=${encodeURIComponent('LTAG/05')}`);
  assert.equal(known.status, 200);
  assert.equal(known.body.trueDeg, 52.7);
  assert.equal(known.body.runwayEnd, 'LTAG/05');
  for (const p of [`/api/magnetic/to-true?${at}&runwayEnd=${encodeURIComponent('LTAG/99')}`, `/api/magnetic/to-true?${at}`]) {
    const r = await get(p);
    assert.equal(r.status, 200, p);
    assert.equal(r.body.runwayEnd, undefined, p);
    assert.equal(r.body.trueDeg, (50 + r.body.variationDeg + 360) % 360, p);
  }
});
