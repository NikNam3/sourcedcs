'use strict';

/* Tests the pure utility functions in store.js — extracted from server.js
   in the Phase 2 architecture pass (see the repo-root architecture plan). */

const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('../store.js');

/* ══════════════════════════════════════════════════════════
   parseCallsign
══════════════════════════════════════════════════════════ */

test('parseCallsign: full format extracts the quoted callsign', () => {
  assert.equal(store.parseCallsign('(101st) John Smith "VIPER"'), 'VIPER');
});

test('parseCallsign: bare format (no quoted callsign) falls back to display name', () => {
  assert.equal(store.parseCallsign('(101st) John Smith'), 'John Smith');
});

test('parseCallsign: no parenthetical at all returns the whole nick trimmed', () => {
  assert.equal(store.parseCallsign('  Just A Name  '), 'Just A Name');
});

test('parseCallsign: empty/missing nick returns empty string', () => {
  assert.equal(store.parseCallsign(''), '');
  assert.equal(store.parseCallsign(null), '');
});

/* ══════════════════════════════════════════════════════════
   sanitizeStr
══════════════════════════════════════════════════════════ */

test('sanitizeStr: trims, coerces null/undefined to empty string, truncates to maxLen', () => {
  assert.equal(store.sanitizeStr('  hello  ', 10), 'hello');
  assert.equal(store.sanitizeStr(null, 10), '');
  assert.equal(store.sanitizeStr(undefined, 10), '');
  assert.equal(store.sanitizeStr('this is way too long', 4), 'this');
});

/* ══════════════════════════════════════════════════════════
   saveJSON / loadJSON — atomic write
══════════════════════════════════════════════════════════ */

test('saveJSON: round-trips and leaves no temp file behind', () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'savejson-'));
  const f = path.join(dir, 'x.json');
  store.saveJSON(f, { a: 1 });
  store.saveJSON(f, { a: 2 });
  assert.deepEqual(store.loadJSON(f, null), { a: 2 });
  assert.deepEqual(fs.readdirSync(dir), ['x.json']);
  fs.rmSync(dir, { recursive: true });
});

test('saveJSON: a failed write keeps the previous file intact and cleans up', () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'savejson-'));
  const f = path.join(dir, 'x.json');
  store.saveJSON(f, { keep: 'me' });
  const circular = {}; circular.self = circular;
  assert.throws(() => store.saveJSON(f, circular));
  assert.deepEqual(store.loadJSON(f, null), { keep: 'me' });
  assert.deepEqual(fs.readdirSync(dir), ['x.json']);
  fs.rmSync(dir, { recursive: true });
});
