const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { refdataDir, assertRefdata } = require('../refdata-dir');

test('refdataDir defaults to <repo>/refdata, which exists', () => {
  const dir = refdataDir({});
  assert.ok(dir.endsWith(`${path.sep}refdata`), dir);
  assert.ok(fs.existsSync(dir), dir);
});

test('REFDATA_DIR overrides the default', () => {
  assert.strictEqual(refdataDir({ REFDATA_DIR: '/x' }), '/x');
});

test('assertRefdata throws on a directory without the files, naming the path', () => {
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'atobrief-refdata-'));
  try {
    assert.throws(() => assertRefdata(empty), (err) => {
      assert.match(err.message, /^refdata: cannot read /);
      assert.ok(err.message.includes(empty), err.message);
      return true;
    });
  } finally {
    fs.rmSync(empty, { recursive: true, force: true });
  }
});

test('assertRefdata accepts the shipped refdata directory', () => {
  assert.doesNotThrow(() => assertRefdata(refdataDir({})));
});

test('refdataGuard 404s the non-data parts of refdata/ and passes the data files', () => {
  const { refdataGuard } = require('../refdata-dir');
  const run = (p) => {
    let status = null, nexted = false;
    const res = { sendStatus(s) { status = s; return this; } };
    refdataGuard({ path: p }, res, () => { nexted = true; });
    return nexted ? 'next' : status;
  };
  for (const p of ['/node_modules/ajv/package.json', '/check/load.mjs', '/tools/x.js', '/tools',
    '/package.json', '/package-lock.json', '/%6Eode_modules/x', '/./check/load.mjs',
    '/weapons/../check/load.mjs', '/weapons/%2e%2e/check/load.mjs', '/weapons/..%2fcheck/load.mjs', '/weapons/%E0%A4%A.json']) {
    assert.strictEqual(run(p), 404, p);
  }
  for (const p of ['/sam-systems.json', '/weapons/short-codes.json', '/airfields/Syria.json', '/schema/theaters.schema.json']) {
    assert.strictEqual(run(p), 'next', p);
  }
});
