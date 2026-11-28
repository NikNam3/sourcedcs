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
