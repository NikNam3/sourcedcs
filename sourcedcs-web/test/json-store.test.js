'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const jsonFile = require('../json-file');
const { openJson } = require('../records/json-store');
const { ok, done, refused } = require('../records/answers');
const { writeData } = require('./helpers/boot');

const file = (name) => path.join(process.env.DATA_DIR, name);

async function withBrokenDisk(fn) {
  const real = jsonFile.saveJSON;
  jsonFile.saveJSON = () => { throw new Error('disk full'); };
  try { return await fn(); } finally { jsonFile.saveJSON = real; }
}

test('a saved value is on disk and read back by a fresh store', () => {
  writeData({});
  assert.equal(openJson('x.json', {}).put({ a: 2 }), null);
  assert.deepEqual(openJson('x.json', {}).get(), { a: 2 });
});

test('loading a missing file gives the fallback and writes nothing', () => {
  writeData({});
  assert.deepEqual(openJson('x.json', { a: 1 }).get(), { a: 1 });
  assert.equal(fs.existsSync(file('x.json')), false);
});

test('upgrade runs on load, in memory only', () => {
  writeData({ 'x.json': { v: 1 } });
  const f = openJson('x.json', null, { upgrade: raw => ({ ...raw, v: 2 }) });
  assert.deepEqual(f.get(), { v: 2 });
  assert.deepEqual(JSON.parse(fs.readFileSync(file('x.json'), 'utf8')), { v: 1 });
});

test('a failed save keeps the old value and refuses with the reason', async () => {
  writeData({});
  const f = openJson('x.json', { a: 1 });
  f.get();
  const answer = await withBrokenDisk(() => f.put({ a: 2 }));
  assert.deepEqual(answer, { ok: false, status: 500, error: 'disk full' });
  assert.deepEqual(f.get(), { a: 1 });
});

test('keep: the new value stays although the save failed', async () => {
  writeData({});
  const f = openJson('x.json', { a: 1 });
  const answer = await withBrokenDisk(() => f.put({ a: 2 }, { keep: true }));
  assert.equal(answer.ok, false);
  assert.deepEqual(f.get(), { a: 2 });
});

test('nextId counts up from the highest id at load', () => {
  writeData({ 'x.json': [{ id: 3 }, { id: 7 }, { name: 'no id' }] });
  const f = openJson('x.json', []);
  assert.deepEqual([f.nextId(), f.nextId()], [8, 9]);
});

test('an answer is a copy: changing it does not change the stored value', () => {
  const stored = { list: [1] };
  ok(stored).value.list.push(2);
  done(stored).result.list.push(3);
  assert.deepEqual(stored, { list: [1] });
});

test('the shapes of the answers', () => {
  const read = ok(5);
  assert.deepEqual({ ...read, asOf: null }, { state: 'OK', value: 5, asOf: null, old: false });
  assert.ok(!isNaN(Date.parse(read.asOf)));
  assert.deepEqual(done({ id: 1 }), { ok: true, result: { id: 1 } });
  assert.deepEqual(refused(404, 'gone'), { ok: false, status: 404, error: 'gone' });
});

test('the file is read when it is opened, so a read that fails later cannot empty it', () => {
  const { writeData } = require('./helpers/boot');
  const { openJson } = require('../records/json-store');
  const jsonFile = require('../json-file');
  writeData({ 'early.json': [{ id: 1 }] });
  const file = openJson('early.json', []);
  const { loadJSON } = jsonFile;
  jsonFile.loadJSON = (_file, fallback) => fallback;
  try { assert.deepEqual(file.get(), [{ id: 1 }]); } finally { jsonFile.loadJSON = loadJSON; }
});
