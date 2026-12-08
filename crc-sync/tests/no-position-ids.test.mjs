// DES-ROLES §2, §4.2 (docs/wip/ROLES-PLAN-S2.md Task 7): a rule in crc-sync/src/efsp names a role (ROLES.X, [ROLES.X]),
// never a Position id. Position ids belong in the facility files and in tests.
//
// Every .js under crc-sync/src/** (keyed 'src/<rel>') and crc-desktop/app/public/js/** (keyed 'public/js/<rel>') is
// scanned with its comments stripped (all of both since slice 7 P4; slices 2-6 scanned src/efsp and panels/efsp). A hit is:
//   - a quoted Position id of any shipped facility file, or a quoted role name ('X', "X", `X`);
//   - an unquoted object key `X:` with X as above (outside strings);
//   - a quoted Facility id of a shipped file, or 'RANGES';
//   - a quoted Bay id of a shipped file (a Bay's job is its `view`, never its id: DES-ROLES §4.3, slice 6).
// A line carrying the marker "not a Position id" (in a comment) is skipped: a string that only looks like one says so.
// ALLOW is the role vocabulary itself. PENDING held the sites later slices removed; it is empty since slice 6 and must
// stay so (a test pins it).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { ROLE_NAMES } = require('../src/efsp/authority/roles.js');

// All of crc-sync/src (keyed 'src/<rel>') and the client's renderer js (keyed 'public/js/<rel>'), DES-ROLES §7 (slice 7 P4).
const SRC = path.join(import.meta.dirname, '../src');
const SRC_PREFIX = 'src/';
const CLIENT = path.join(import.meta.dirname, '../../crc-desktop/app/public/js');
const CLIENT_PREFIX = 'public/js/';
const CONFIG = path.join(import.meta.dirname, '../config');
const MARKER = 'not a Position id';
// Words of another scheme that are spelled like a Facility id or a role (file -> the words, and why). A hit of one of
// these words in its file is not a hit; any other word there still is. Each word must still occur in its file.
const SCHEME_WORDS = {
  'src/radars.js': [['TACTICAL'], 'a radar kind\'s draw scheme (ATC or TACTICAL, ADR 0088), not the TACTICAL Facility'],
  'src/surveillance/presentation.js': [['TACTICAL'], 'the contact\'s draw scheme (ADR 0088), not the TACTICAL Facility'],
  'public/js/geojson.js': [['TACTICAL'], 'the contact\'s draw scheme on the map feature (ADR 0088)'],
  'public/js/dock-handle.js': [['CARRIER', 'PAR'], 'the dock panel titles (the CARRIER and PAR panels), not a Facility or a Position'],
  'public/js/panels/radar-panel.js': [['CARRIER'], 'a radar type\'s label in the radar list (a carrier\'s radar), not the CARRIER Facility'],
};
const ALLOW = {
  'src/efsp/authority/roles.js': 'the role vocabulary: the one place a role is written as a string',
  'public/js/panels/efsp/roles.js': 'the client mirror of the role vocabulary',
};
// file (relative to src/efsp, or 'panels/efsp/<rel>' for the client) -> [hits, the slice that removes them (docs/wip/DES-ROLES.md §6)]
const PENDING = {
};

const files = fs.readdirSync(CONFIG).filter(f => /^efsp-facility-.*\.json$/.test(f))
  .map(f => JSON.parse(fs.readFileSync(path.join(CONFIG, f), 'utf8')));
const POSITION_IDS = [...new Set(files.flatMap(f => f.positions))];
const FACILITY_IDS = [...new Set([...files.map(f => f.facility), 'RANGES'])];
const BAY_IDS = [...new Set(files.flatMap(f => Object.values(f.bays || {}).flat().map(b => b.bayId)))];
const NAMES = [...new Set([...POSITION_IDS, ...ROLE_NAMES])];
const alt = (xs) => xs.map(x => x.replace(/[$]/g, '\\$&')).join('|');
const QUOTED = new RegExp(`(['"\`])(${alt([...NAMES, ...FACILITY_IDS, ...BAY_IDS])})\\1`, 'g');
const KEY = new RegExp(`(?<![\\w$.])(${alt(NAMES)})\\s*:(?!:)`, 'g');

const REGEX_AFTER = new Set(['(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '<', '>', '~', '^']);
const REGEX_AFTER_WORDS = /(?:^|[^\w$])(?:return|typeof|case|do|else|in|of|new|delete|void|throw|yield|await)$/;

/**
 * The source with its comments blanked (`code`) and also its string, template and regex bodies blanked (`bare`),
 * newlines and columns kept. A small tokenizer: a `//` or `/*` inside a string or a regex literal is not a comment.
 */
function strip(src) {
  const code = src.split('');
  const bare = src.split('');
  const blank = (arr, from, to) => { for (let k = from; k < to; k++) if (arr[k] !== '\n') arr[k] = ' '; };
  let i = 0;
  let lastSig = '';       // the last significant character outside comments
  let lastWord = '';      // the code before it, for `return /re/`
  const templateDepth = []; // brace depth at each open `${`
  let braces = 0;
  const n = src.length;
  const skipString = (q) => { // i at the opening quote; returns the index after the closing one
    let j = i + 1;
    while (j < n && src[j] !== q && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1;
    return Math.min(j + 1, n);
  };
  const skipTemplate = (start) => { // from just after ` or }, to after the closing ` or the opening ${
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
    if (c === '/' && d === '/') { const e = src.indexOf('\n', i); const end = e < 0 ? n : e; blank(code, i, end); blank(bare, i, end); i = end; continue; }
    if (c === '/' && d === '*') { const e = src.indexOf('*/', i + 2); const end = e < 0 ? n : e + 2; blank(code, i, end); blank(bare, i, end); i = end; continue; }
    if (c === '\'' || c === '"') { const end = skipString(c); blank(bare, i + 1, end - 1); i = end; lastSig = c; continue; }
    if (c === '`' || (c === '}' && templateDepth.length && templateDepth[templateDepth.length - 1] === braces)) {
      if (c === '}') templateDepth.pop();
      const r = skipTemplate(i + 1);
      blank(bare, i + 1, r.open ? r.end - 2 : r.end - 1);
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
      blank(code, i + 1, j); blank(bare, i + 1, j);
      i = j + 1; while (i < n && /[a-z]/.test(src[i])) i++;
      lastSig = '/'; continue;
    }
    if (c === '{') braces++;
    else if (c === '}') braces--;
    if (!/\s/.test(c)) { lastSig = c; lastWord = /[\w$]/.test(c) ? lastWord + c : ''; }
    else if (lastWord) lastWord += ' ';
    if (lastWord.length > 40) lastWord = lastWord.slice(-40);
    i++;
  }
  return { code: code.join(''), bare: bare.join('') };
}

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else if (e.name.endsWith('.js')) out.push(p);
  }
  return out;
}

/** Every hit in one source text, `line: match`. */
function hitsIn(src) {
  const raw = src.split('\n');
  const { code, bare } = strip(src);
  const codeLines = code.split('\n');
  const bareLines = bare.split('\n');
  const out = [];
  raw.forEach((line, i) => {
    if (line.includes(MARKER)) return;
    for (const m of codeLines[i].matchAll(QUOTED)) out.push(`${i + 1}: ${m[0]}`);
    for (const m of bareLines[i].matchAll(KEY)) out.push(`${i + 1}: ${m[1]}:`);
  });
  return out;
}

/** The scanned file -> its key in ALLOW and PENDING. */
const absOf = (rel) => rel.startsWith(CLIENT_PREFIX) ? path.join(CLIENT, rel.slice(CLIENT_PREFIX.length)) : path.join(SRC, rel.slice(SRC_PREFIX.length));

function scan() {
  const byFile = {};
  const files = [
    ...walk(SRC).map(f => [f, SRC_PREFIX + path.relative(SRC, f)]),
    ...walk(CLIENT).map(f => [f, CLIENT_PREFIX + path.relative(CLIENT, f)]),
  ];
  for (const [f, relRaw] of files) {
    const rel = relRaw.split(path.sep).join('/');
    if (ALLOW[rel]) continue;
    const words = SCHEME_WORDS[rel] ? SCHEME_WORDS[rel][0] : [];
    const hits = hitsIn(fs.readFileSync(f, 'utf8')).filter(h => !words.some(w => new RegExp(`^\\d+: (['"\`])${w}\\1$`).test(h))); // quoted only: a key X: is still a hit
    if (hits.length) byFile[rel] = hits;
  }
  return byFile;
}

test('the scan reads its names from the shipped files and the role vocabulary', () => {
  // STATE-MODEL-PLAN-S2 Task 14: the shipped files are ADR 0177's (no carrier or tactical Facility, H204; no Bays: a
  // Position's `sections` name view kinds, not ids). The role vocabulary still holds every role name.
  for (const id of ['OPS', 'CD', 'GC', 'LC', 'AP', 'PAR', 'CTR']) assert.ok(POSITION_IDS.includes(id), id);
  assert.ok(NAMES.includes('CV_APP') && NAMES.includes('RANGE'));
  for (const f of ['INCIRLIK', 'CENTER', 'RANGES']) assert.ok(FACILITY_IDS.includes(f), f);
  assert.deepEqual(BAY_IDS, []);
});

test('the pending list is empty and stays so (DES-ROLES slice 6)', () => {
  assert.deepEqual(PENDING, {});
});

test('the comment stripper keeps code and strings, and drops only comments', () => {
  const src = [
    "const a = 'GC'; // 'LC' in a comment",
    '/* AP: 1 */ const b = { AP: 1 };',
    "const url = 'http://x/LC'; const c = 'CD';",
    "const re = /\\/\\/'PAR'/; const d = 'OPS';",
    'const t = `${x}//`; const e = "CTR";',
    "const s = 'GC: is text'; // not a Position id would be needed for 'LC'",
    "const m = 'LC'; // not a Position id: the marker skips the line",
    '/** a JSDoc AP: here */',
    "const q = x ? `a${'TAC_C2'}b` : 0;",
  ].join('\n');
  assert.deepEqual(hitsIn(src), ["1: 'GC'", '2: AP:', "3: 'CD'", "4: 'OPS'", '5: "CTR"', "9: 'TAC_C2'"]);
});

test('no Position id or role string in crc-sync/src or the client\'s public/js outside the allow-list and the pending list (DES-ROLES §2, §7)', () => {
  const byFile = scan();
  const unexpected = Object.entries(byFile).filter(([f]) => !PENDING[f]).flatMap(([f, hits]) => hits.map(h => `${f}:${h}`));
  assert.deepEqual(unexpected, [], 'name a role (ROLES.X, [ROLES.X]) and look the acting Position\'s role up instead');
  for (const [f, [count, slice]] of Object.entries(PENDING)) {
    const now = (byFile[f] || []).length;
    assert.ok(now <= count, `${f}: ${now} hits, the pending list allows ${count} (slice ${slice})\n${(byFile[f] || []).join('\n')}`);
    assert.ok(now > 0, `${f} is clean: take it off the pending list`);
  }
});

test('the allow-list and the pending list name files that exist', () => {
  for (const rel of [...Object.keys(ALLOW), ...Object.keys(PENDING), ...Object.keys(SCHEME_WORDS)]) assert.ok(fs.existsSync(absOf(rel)), rel);
});

test('every scheme word still occurs, quoted, in its file (the allow-list only shrinks)', () => {
  for (const [rel, [words, reason]] of Object.entries(SCHEME_WORDS)) {
    assert.ok(reason, `${rel}: say why`);
    const { code } = strip(fs.readFileSync(absOf(rel), 'utf8'));
    for (const w of words) assert.ok(new RegExp(`(['"\`])${w}\\1`).test(code), `${rel} no longer has '${w}': take it off SCHEME_WORDS`);
  }
});

test('the scan covers all of crc-sync/src and the client\'s public/js', () => {
  assert.ok(walk(SRC).some(f => f.endsWith(path.join('src', 'radars.js'))), 'outside src/efsp');
  assert.ok(walk(CLIENT).some(f => f.endsWith(path.join('js', 'dock-handle.js'))), 'outside panels/efsp');
});
