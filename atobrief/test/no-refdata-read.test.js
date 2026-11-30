'use strict';
// Guard (docs/wip/DES-SSOT-P05.md section 5.4): atobrief's server reads its reference data from the SOT, never from
// a refdata/ file. The browser's /refdata/v1/... URLs are routes, not reads, so a URL string is allowed.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
// Server code: every .js file outside public/ (the browser), test/ and node_modules/.
const SKIP = new Set(['public', 'test', 'node_modules']);

function serverFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...serverFiles(abs));
    else if (entry.name.endsWith('.js')) out.push(abs);
  }
  return out;
}

// A refdata path a file read would use: the directory variable, a relative path, a path built from parts,
// require() of a refdata file, or the old helper.
const READS = [
  /REFDATA_DIR/,
  /\.\.\/refdata\b/,
  /['"`](\.\/)?refdata\//,
  /['"`]\/refdata['"`/](?!v1\b)/,
  /path\.(join|resolve)\([^)]*['"`]refdata['"`]/,
  /require\([^)]*refdata[^)]*\)/,
  /refdataDir|assertRefdata/,
];

test('atobrief server code reads no refdata path', () => {
  const hits = [];
  for (const file of serverFiles(ROOT)) {
    fs.readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
      if (READS.some((re) => re.test(line))) hits.push(`${path.relative(ROOT, file)}:${i + 1}: ${line.trim()}`);
    });
  }
  assert.deepEqual(hits, []);
});

test('the image ships no refdata/', () => {
  const dockerfile = fs.readFileSync(path.join(ROOT, 'Dockerfile'), 'utf8');
  assert.doesNotMatch(dockerfile, /^\s*COPY\s+--from=refdata\b/m);
});
