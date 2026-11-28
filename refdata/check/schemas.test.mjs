import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import Ajv from 'ajv';
import { REFDATA_DIR, listRefdata, readRefdata } from './load.mjs';

// A file under airfields/ is kind `airfields`; any other file's kind is its path without `.json`, `/` -> `-`.
function kindOf(rel) {
  if (rel.startsWith('airfields/')) return 'airfields';
  return rel.replace(/\.json$/, '').replaceAll('/', '-');
}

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
    const kind = kindOf(rel);
    const schemaRel = `schema/${kind}.schema.json`;
    assert.ok(existsSync(join(REFDATA_DIR, schemaRel)), `${rel}: no ${schemaRel}`);
    const schema = readRefdata(schemaRel);
    assert.equal(schema.$id, kind, `${schemaRel}: $id must be ${kind}`);
    const validate = ajv.getSchema(kind) ?? ajv.compile(schema);
    const data = readRefdata(rel);
    assert.ok(validate(data), `${rel}: ${ajv.errorsText(validate.errors)}`);
    assert.equal(data.schemaVersion, 1, `${rel}: schemaVersion`);
    assert.equal(typeof data._comment, 'string', `${rel}: _comment`);
  }
});
