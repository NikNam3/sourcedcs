'use strict';
// Every browser file parses. The browser loads some as classic scripts, so one syntax error there leaves its globals
// undefined and breaks a whole editor without failing any other test.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const PUBLIC_JS = path.resolve(__dirname, '..', 'public', 'js');

function jsFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) return jsFiles(abs);
    return /\.(m?js)$/.test(e.name) ? [abs] : [];
  });
}

test('every file under public/js passes node --check', () => {
  const files = jsFiles(PUBLIC_JS);
  assert.ok(files.length > 0);
  const broken = [];
  for (const file of files) {
    const r = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
    if (r.status !== 0) broken.push(`${path.relative(PUBLIC_JS, file)}: ${r.stderr.split('\n').slice(0, 5).join(' | ')}`);
  }
  assert.deepEqual(broken, []);
});
