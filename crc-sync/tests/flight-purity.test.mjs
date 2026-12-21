// The flight machines are pure (docs/wip/DES-STATE-MODEL.md §2 goal 3, §8; STATE-MODEL-PLAN-S1 global constraints):
// every .js under crc-sync/src/flight/** is scanned with its comments stripped and fails on
//   - a require( whose argument is not a string literal, or a relative path leaving src/flight/, other than
//     src/efsp/authority/roles.js (the role vocabulary) reached at the right depth; a dynamic import( likewise;
//   - Date, Math.random, setTimeout, setInterval, setImmediate, process. or performance. (time is ctx.now, ids come
//     from ctx.nextId, and nothing schedules or reads the host).
// A hit reads `<file>: <word>`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const SRC = path.join(import.meta.dirname, '../src');
const FLIGHT = path.join(SRC, 'flight');
const ROLES = path.join(SRC, 'efsp/authority/roles.js');
const GEO = path.join(SRC, 'geo.js'); // pure sphere maths, requires nothing

const WORDS = [
  [/\bDate\b/, 'Date'],
  [/\bMath\s*\.\s*random\b/, 'Math.random'],
  [/\bsetTimeout\b/, 'setTimeout'],
  [/\bsetInterval\b/, 'setInterval'],
  [/\bsetImmediate\b/, 'setImmediate'],
  [/(?<![\w$.])process\s*\./, 'process.'],
  [/(?<![\w$.])performance\s*\./, 'performance.'],
  [/(?<![\w$.])import\s*\(/, 'import('],
];

const REGEX_AFTER = new Set(['(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '<', '>', '~', '^']);
const REGEX_AFTER_WORDS = /(?:^|[^\w$])(?:return|typeof|case|do|else|in|of|new|delete|void|throw|yield|await)$/;

/**
 * The source with its comments blanked, strings and regex literals kept, newlines kept. The tokenizer of
 * no-position-ids.test.mjs, cut to that one output: a `//` inside a string, template or regex is not a comment.
 */
function stripComments(src) {
  const code = src.split('');
  const blank = (from, to) => { for (let k = from; k < to; k++) if (code[k] !== '\n') code[k] = ' '; };
  const n = src.length;
  const templateDepth = [];
  let braces = 0;
  let lastSig = '';
  let lastWord = '';
  let i = 0;
  const skipString = (q) => { let j = i + 1; while (j < n && src[j] !== q && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1; return Math.min(j + 1, n); };
  const skipTemplate = (start) => {
    let j = start;
    while (j < n) {
      if (src[j] === '\\') { j += 2; continue; }
      if (src[j] === '`') return { end: j + 1, open: false };
      if (src[j] === '$' && src[j + 1] === '{') return { end: j + 2, open: true };
      j++;
    }
    return { end: n, open: false };
  };
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (c === '/' && d === '/') { const e = src.indexOf('\n', i); const end = e < 0 ? n : e; blank(i, end); i = end; continue; }
    if (c === '/' && d === '*') { const e = src.indexOf('*/', i + 2); const end = e < 0 ? n : e + 2; blank(i, end); i = end; continue; }
    if (c === '\'' || c === '"') { i = skipString(c); lastSig = c; continue; }
    if (c === '`' || (c === '}' && templateDepth.length && templateDepth[templateDepth.length - 1] === braces)) {
      if (c === '}') templateDepth.pop();
      const r = skipTemplate(i + 1);
      if (r.open) templateDepth.push(braces);
      i = r.end; lastSig = '`'; continue;
    }
    if (c === '/' && (lastSig === '' || REGEX_AFTER.has(lastSig) || REGEX_AFTER_WORDS.test(lastWord.trimEnd()))) {
      let j = i + 1; let inClass = false;
      while (j < n && src[j] !== '\n') {
        if (src[j] === '\\') { j += 2; continue; }
        if (src[j] === '[') inClass = true; else if (src[j] === ']') inClass = false;
        else if (src[j] === '/' && !inClass) break;
        j++;
      }
      i = j + 1; while (i < n && /[a-z]/.test(src[i])) i++;
      lastSig = '/'; continue;
    }
    if (c === '{') braces++;
    else if (c === '}') braces--;
    if (!/\s/.test(c)) { lastSig = c; lastWord = /[\w$]/.test(c) ? lastWord + c : ''; } else if (lastWord) lastWord += ' ';
    if (lastWord.length > 40) lastWord = lastWord.slice(-40);
    i++;
  }
  return code.join('');
}

/** Is `spec`, required from the file at `abs`, a path the machines may reach? */
function allowedRequire(abs, spec) {
  if (!spec.startsWith('./') && !spec.startsWith('../')) return false;
  const target = path.resolve(path.dirname(abs), spec);
  return target === ROLES || target === GEO || target.startsWith(FLIGHT + path.sep);
}

/** Every hit in one file's source, `<rel>: <word>`; `abs` places it (its requires resolve from there). */
function scanSource(abs, src) {
  const rel = path.relative(SRC, abs).split(path.sep).join('/');
  const code = stripComments(src);
  const out = [];
  for (const m of code.matchAll(/(?<![\w$.])require\s*\(/g)) {
    const lit = /^\s*(['"`])([^'"`\n]*)\1\s*\)/.exec(code.slice(m.index + m[0].length));
    if (!lit || (lit[1] === '`' && lit[2].includes('${'))) out.push(`${rel}: require(<expression>)`);
    else if (!allowedRequire(abs, lit[2])) out.push(`${rel}: require('${lit[2]}')`);
  }
  for (const [re, word] of WORDS) if (re.test(code)) out.push(`${rel}: ${word}`);
  return out;
}

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else if (e.name.endsWith('.js')) out.push(p);
  }
  return out;
}

test('the guard sees what it must and nothing in comments or strings that only look like it', () => {
  const at = (rel) => path.join(FLIGHT, rel);
  const hits = (rel, src) => scanSource(at(rel), src);
  assert.deepEqual(hits('facts/x.js', "const fs = require('fs');"), ["flight/facts/x.js: require('fs')"]);
  assert.deepEqual(hits('facts/x.js', "require('node:path')"), ["flight/facts/x.js: require('node:path')"]);
  assert.deepEqual(hits('facts/x.js', "require('../../efsp/board-store.js')"), ["flight/facts/x.js: require('../../efsp/board-store.js')"]);
  assert.deepEqual(hits('facts/x.js', "require('../../../config/x.json')"), ["flight/facts/x.js: require('../../../config/x.json')"]);
  assert.deepEqual(hits('facts/x.js', 'require(name)'), ['flight/facts/x.js: require(<expression>)']);
  assert.deepEqual(hits('facts/x.js', 'require(`./${n}.js`)'), ['flight/facts/x.js: require(<expression>)']);
  assert.deepEqual(hits('x.js', "require('../efsp/authority/roles.js')"), []);
  assert.deepEqual(hits('facts/x.js', "require('../../efsp/authority/roles.js')"), []);
  assert.deepEqual(hits('x.js', "require('../../efsp/authority/roles.js')"), ["flight/x.js: require('../../efsp/authority/roles.js')"]);
  assert.deepEqual(hits('facts/x.js', "require('../fact-kit.js'); require('./place/y.js')"), []);
  assert.deepEqual(hits('x.js', 'const t = Date.now();'), ['flight/x.js: Date']);
  assert.deepEqual(hits('x.js', 'new Date(0)'), ['flight/x.js: Date']);
  assert.deepEqual(hits('x.js', 'Math.random()'), ['flight/x.js: Math.random']);
  assert.deepEqual(hits('x.js', 'setTimeout(f, 1); setInterval(f, 1)'), ['flight/x.js: setTimeout', 'flight/x.js: setInterval']);
  assert.deepEqual(hits('x.js', 'process.env.X'), ['flight/x.js: process.']);
  assert.deepEqual(hits('x.js', 'performance.now()'), ['flight/x.js: performance.']);
  assert.deepEqual(hits('x.js', "import('fs')"), ['flight/x.js: import(']);
  assert.deepEqual(hits('x.js', [
    '// Date.now() and require(\'fs\') in a comment',
    '/* setTimeout, process.env */',
    "const s = 'http://x'; const updatedAt = ctx.now; const processed = 1;",
    'const re = /\\/\\//; const m = Math.max(1, 2);',
  ].join('\n')), []);
});

test('src/flight/** is pure: no I/O require, no clock, no randomness, no timers, no process', () => {
  const files = walk(FLIGHT);
  assert.ok(files.some(f => f.endsWith(path.join('flight', 'fact-kit.js'))), 'the scan reaches src/flight');
  const hits = files.flatMap(f => scanSource(f, fs.readFileSync(f, 'utf8')));
  assert.deepEqual(hits, [], 'take time from ctx.now and ids from ctx.nextId; require only inside src/flight');
});
