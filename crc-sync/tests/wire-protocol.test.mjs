import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

// docs/adr/0103: the wire protocol number cannot be forgotten. The wire surface (message types, the kept store families' op kinds,
// top-level frame keys, the flight wire's types and frames) is compared with tests/fixtures/wire-surface.json; a change without
// `npm run wire:record` fails here.

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const { computeSurface } = require('../tools/wire-surface.js');
const { parseProtocol, shouldBump, nextProtocol, releasedProtocol } = require('../tools/wire-record.js');
const { WIRE_PROTOCOL } = require('../src/wire-protocol.js');
const fixture = JSON.parse(fs.readFileSync(path.join(HERE, 'fixtures', 'wire-surface.json'), 'utf8'));

const INSTRUCTION = 'the wire changed: run `npm run wire:record` (bumps WIRE_PROTOCOL in both copies if the last release already shipped this number)';

test('the wire surface matches the recorded fixture', () => {
  const now = computeSurface();
  for (const key of Object.keys({ ...now, ...fixture.surface })) {
    assert.deepEqual(now[key], fixture.surface[key], `${INSTRUCTION}. Differs: ${key}`);
  }
});

test('every store family and every synced store is on the wire surface', () => {
  const { FAMILIES } = require('../src/efsp/wire/families');
  const { STORE_SYNC } = require('../src/efsp/stores.js');
  const surface = fixture.surface;
  for (const f of FAMILIES.filter(f => f.type.endsWith('-mutation'))) {
    assert.ok((surface.storeOpKinds[f.type] || []).length, `${f.type} has no op kinds on the surface: add its store's list to storeOpKinds in tools/wire-surface.js`);
  }
  for (const s of STORE_SYNC) {
    assert.ok(surface.frameKeys[s.deltaType], `${s.deltaType} has no frame keys on the surface: build it in frameKeys in tools/wire-surface.js`);
    assert.ok(surface.storeSync.some(e => e.key === s.key), s.key);
  }
});

// STATE-MODEL-PLAN-S2 Task 15: the flight wire (src/flight-runtime/wire/) is the scan's, every message and frame type and
// the keys of its frames, and the heartbeat carries the flight world's sequence.
test('every flight message and frame type is on the wire surface, with its frame keys', () => {
  const { MESSAGE_TYPES } = require('../src/flight-runtime/wire/messages.js');
  const { FRAME_TYPES } = require('../src/flight-runtime/wire/frames.js');
  const surface = fixture.surface;
  for (const t of MESSAGE_TYPES) assert.ok(surface.clientToServer.includes(t), t);
  for (const t of FRAME_TYPES) {
    assert.ok(surface.serverToClient.includes(t), t);
    assert.ok(surface.frameKeys[t], `${t} has no frame keys on the surface`);
  }
  for (const k of ['flightSeq', 'flightEpoch']) assert.ok(surface.frameKeys['efsp-heartbeat'].includes(k), k);
});

test('the fixture was recorded at the current WIRE_PROTOCOL', () => {
  assert.equal(fixture.protocol, WIRE_PROTOCOL, `${INSTRUCTION}. (fixture says ${fixture.protocol}, the code says ${WIRE_PROTOCOL})`);
});

test('WIRE_PROTOCOL is a positive integer and update-required is on the wire surface', () => {
  assert.ok(Number.isInteger(WIRE_PROTOCOL) && WIRE_PROTOCOL >= 1);
  assert.ok(fixture.surface.serverToClient.includes('update-required'));
});

test('the per-frame envelope version stays 1', () => {
  for (const [type, keys] of Object.entries(fixture.surface.frameKeys)) assert.ok(keys.includes('version'), type);
  assert.match(fs.readFileSync(path.join(HERE, '..', 'src', 'ws-hub.js'), 'utf8'), /^const VERSION  = 1;/m);
});

test('wire:record bump rule: bump only when the last release already shipped the current number', () => {
  assert.equal(shouldBump(2, 2), true);
  assert.equal(shouldBump(3, 2), false, 'already ahead of the release: lanes share one bump');
  assert.equal(shouldBump(2, null), true, 'no tag or no file at the tag');
});

test('wire:record reads the released protocol from the newest crc-desktop tag', () => {
  const calls = [];
  const git = (args) => { calls.push(args.join(' ')); return args[0] === 'tag' ? 'crc-desktop-v1.4.0\ncrc-desktop-v1.3.9\n' : 'export const WIRE_PROTOCOL = 5;\n'; };
  assert.equal(releasedProtocol(git), 5);
  assert.match(calls[1], /^show crc-desktop-v1\.4\.0:crc-desktop\/app\/public\/js\/wire-protocol\.js$/);
  assert.equal(releasedProtocol((a) => (a[0] === 'tag' ? '' : '')), 1, 'no tag: the pre-handshake baseline');
  assert.equal(releasedProtocol((a) => { if (a[0] === 'tag') return 'crc-desktop-v1.0.0\n'; throw new Error('missing'); }), 1, 'a tag without the file is protocol 1, not unknown');
  assert.equal(releasedProtocol(() => { throw new Error('git failed'); }), null);
  assert.equal(parseProtocol('module.exports = { WIRE_PROTOCOL: 7 };'), 7);
});

test('wire:record is idempotent: against a tag with no record file, running it twice gives one bump at most, and none at 2', () => {
  // The last release (v1.5.0, say) predates the file: released = 1. The code is at 2, ahead of it.
  assert.equal(nextProtocol({ current: 2, released: 1, changed: true, force: false }), 2, 'a real change while already ahead does not bump');
  assert.equal(nextProtocol({ current: 2, released: 1, changed: true, force: true }), 2);
  // The release shipped 2: the first real change bumps to 3, the second run sees the surface recorded and stays.
  const first = nextProtocol({ current: 2, released: 2, changed: true, force: false });
  assert.equal(first, 3);
  assert.equal(nextProtocol({ current: first, released: 2, changed: false, force: false }), 3);
  assert.equal(nextProtocol({ current: first, released: 2, changed: true, force: false }), 3, 'even a second change before the release shares the bump');
  assert.equal(nextProtocol({ current: 2, released: 2, changed: false, force: false }), 2, 'no change, no bump');
});
