// The client's ship fixture is what this server sends: the same keys everywhere (crc-desktop/tests/fixtures/ship.json, docs/adr/0226).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FILE, shipSession } from './helpers/ship-fixture.mjs';

/** Every key path; a list counts by all its members, a null says nothing about what is below it. */
function shape(value, at = '', out = new Set()) {
  if (Array.isArray(value)) value.forEach(v => shape(v, `${at}[]`, out));
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) { out.add(`${at}.${k}`); shape(v, `${at}.${k}`, out); }
  return out;
}

test('the fixture has the shape of what is sent (else write it anew: helpers/ship-fixture.mjs)', async () => {
  const is = shape(JSON.parse(fs.readFileSync(FILE, 'utf8'))), sent = shape(JSON.parse(JSON.stringify(await shipSession())));
  assert.deepEqual([...sent].filter(k => !is.has(k)), []);
  assert.deepEqual([...is].filter(k => !sent.has(k)), []);
});
