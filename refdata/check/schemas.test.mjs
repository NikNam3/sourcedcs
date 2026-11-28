import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import Ajv from 'ajv';
import { REFDATA_DIR, kindOf, listRefdata, readRefdata, schemaErrors } from './load.mjs';

test('kind rule', () => {
  assert.equal(kindOf('theaters.json'), 'theaters');
  assert.equal(kindOf('airfields/Syria.json'), 'airfields');
  assert.equal(kindOf('weapons/short-codes.json'), 'weapons-short-codes');
});

test('listRefdata skips the schema, the check, tools and package files', () => {
  const files = listRefdata();
  assert.ok(files.includes('theaters.json'));
  for (const rel of files) {
    assert.doesNotMatch(rel, /^(schema|check|tools|node_modules)\//);
    assert.doesNotMatch(rel, /^package(-lock)?\.json$/);
  }
});

test('readRefdata names the path when a file cannot be read', () => {
  assert.throws(() => readRefdata('no-such-file.json'),
    (err) => err.message.startsWith(`refdata: cannot read ${join(REFDATA_DIR, 'no-such-file.json')}: `));
});

test('every refdata file has a schema with its kind as $id and validates against it', () => {
  const ajv = new Ajv({ allErrors: true });
  for (const rel of listRefdata()) {
    assert.deepEqual(schemaErrors(ajv, rel, readRefdata(rel)), []);
  }
});

test('the schema gate fails a file that violates its schema', () => {
  const ajv = new Ajv({ allErrors: true });
  const bad = JSON.parse(readFileSync(join(REFDATA_DIR, 'check/fixtures/airfields-bad-icao.json'), 'utf8'));
  const errors = schemaErrors(ajv, 'airfields/Fixture.json', bad);
  assert.equal(errors.length, 1, errors.join('; '));
  assert.match(errors[0], /^airfields\/Fixture\.json: .*icao.* must be string/);
});
