// A refusal code the server can send must be listed in src/wire/refusals.js, the flight's or the airspace's list (and so
// worded by the client).
// The scan reads source: a code in an `ok: false` object, or passed to a refuse/fail helper.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { CODES: KEPT_CODES, REFUSAL_CODES } = require('../src/wire/refusals.js');
const { REFUSALS } = require('../src/flight/refusal.js');
const { CODES } = require('../src/airspace/refusal.js');

const SRC = new URL('../src/', import.meta.url).pathname;
function walk(d, out = []) {
  for (const f of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, f.name);
    if (f.isDirectory()) walk(p, out); else if (p.endsWith('.js')) out.push(p);
  }
  return out;
}

function scan() {
  const found = new Map();
  const pats = [
    /ok: ?false[^\n]*reason: ?'([A-Z][A-Z_]{3,})'/g,
    /reason: ?'([A-Z][A-Z_]{3,})'[^\n]*ok: ?false/g,
    /\b_?(?:refuse|_fail|fail|verr|reject|refusal)\w*\([^)]*'([A-Z][A-Z_]{3,})'/g,
    /\b(?:no|refused)\('([A-Z][A-Z_]{3,})'/g,
    /\brefusal: ?'([A-Z][A-Z_]{3,})'/g,
  ];
  for (const f of walk(SRC)) {
    fs.readFileSync(f, 'utf8').split('\n').forEach((l, i) => {
      if (/^\s*(\/\/|\*)/.test(l)) return;
      for (const re of pats) {
        re.lastIndex = 0;
        let m;
        while ((m = re.exec(l))) { if (!found.has(m[1])) found.set(m[1], `${path.relative(SRC, f)}:${i + 1}`); }
      }
    });
  }
  return found;
}

test('every refusal code in source is in REFUSAL_CODES', () => {
  const found = scan();
  assert.ok(found.size >= 10, 'the scan finds the codes at all');
  const missing = [...found].filter(([c]) => !REFUSAL_CODES.includes(c)).map(([c, at]) => `${c} (${at})`);
  assert.deepEqual(missing, [], 'add these to src/wire/refusals.js (or the flight or airspace list) and to crc-desktop panels/flight/refusal-words.js');
});

test('REFUSAL_CODES is the kept families\' codes plus every flight and airspace refusal', () => {
  assert.deepEqual([...REFUSAL_CODES].sort(), [...new Set([...KEPT_CODES, ...Object.keys(REFUSALS), ...CODES])].sort());
});

test('every kept code is still sent somewhere', () => {
  // The flight's codes are REFUSALS' own list (src/flight/refusal.js); some are built from a variable the scan cannot read.
  const found = scan();
  assert.deepEqual(KEPT_CODES.filter(c => !found.has(c)), []);
});

test('the old Board\'s codes are gone with it', () => {
  for (const c of ['NLA_INHIBITED', 'NO_RECEIVING_POSITION', 'NOT_OWNER', 'ASSIGNMENT_REQUIRED', 'BAY_FULL', 'UNDO_UNAVAILABLE',
    'RECEIVER_REQUIRED', 'NOT_A_RECEIVER', 'NOT_IN_TOPOLOGY', 'RELEASE_REQUIRED', 'RELEASE_VOID', 'NOT_RELEASE_POSITION']) {
    assert.equal(REFUSAL_CODES.includes(c), false, c);
  }
});

test('the carrier store\'s undo guard is gone with the carrier runtime (H204, STATE-MODEL-PLAN-S2 Task 16)', () => {
  assert.equal(REFUSAL_CODES.includes('UNDO_BLOCKED'), false);
});
