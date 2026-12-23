// The drawn charts (docs/adr/0202): the SOT's charts.all, a theater at a time, over HTTP behind the login.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import express from 'express';
import { fakeSot } from './helpers/fake-sot.mjs';
const require = createRequire(import.meta.url);
const { createCharts } = require('../src/charts/charts.js');
const { mountChartRoutes } = require('../src/app/http-routes.js');

const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };
const geojson = { type: 'FeatureCollection', features: [] };
const record = (kind) => ({ kind, source: 'AIP-TR', cycle: '2026-11-26', geojson });
const ANSWER = { state: 'OK', asOf: 'test', value: [{ key: 'Caucasus/A', record: record('AIRSPACE') }, { key: 'Syria/TR-LOW', record: record('AIRWAYS') }] };

async function followed(answer) {
  const charts = createCharts();
  charts.start(fakeSot('Syria', { answers: { 'charts.all': answer } }));
  await settle();
  return charts;
}

test('a theater has its own charts; without an answer there is nothing to say', async () => {
  const charts = await followed(ANSWER);
  assert.deepEqual(JSON.parse(charts.of('Syria').json), { theater: 'Syria', charts: [{ name: 'TR-LOW', kind: 'AIRWAYS', geojson }] });
  assert.deepEqual(JSON.parse(charts.of('Nevada').json).charts, []);
  assert.notEqual(charts.of('Syria').etag, charts.of('Nevada').etag);
  assert.equal(charts.of(null), null);
  charts.stop();
  assert.equal(createCharts().of('Syria'), null);
  const none = await followed({ state: 'NONE', reason: 'TEST' });
  assert.equal(none.of('Syria'), null);
  none.stop();
});

test('GET /api/charts: gzipped, a 304 on its ETag, 503 while there is no answer', async (t) => {
  let answer = { json: Buffer.from('{"theater":"Syria","charts":[]}'), etag: '"e"' };
  const app = express();
  mountChartRoutes(app, { charts: { of: (theater) => (theater === 'Syria' ? answer : null) }, theater: () => 'Syria', requireAuth: (_q, _r, next) => next() });
  const server = app.listen(0);
  t.after(() => server.close());
  await new Promise(r => server.once('listening', r));
  const get = (headers) => fetch(`http://127.0.0.1:${server.address().port}/api/charts`, { headers });
  const full = await get({ 'Accept-Encoding': 'gzip' });
  assert.deepEqual([full.status, full.headers.get('content-encoding'), full.headers.get('etag')], [200, 'gzip', '"e"']);
  assert.deepEqual(await full.json(), { theater: 'Syria', charts: [] });
  assert.equal((await get({ 'If-None-Match': '"e"' })).status, 304);
  answer = null;
  assert.equal((await get()).status, 503);
});
