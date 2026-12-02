// DES-ROLES §2, §4.2 (docs/wip/ROLES-PLAN-S2.md Task 7): a rule in crc-sync/src/efsp names a role (ROLES.X, [ROLES.X]),
// never a Position id. Position ids belong in the facility files and in tests.
//
// Every .js under src/efsp/** and crc-desktop/app/public/js/panels/efsp/** (keyed 'panels/efsp/<rel>') is scanned with its comments stripped. A hit is:
//   - a quoted Position id of any shipped facility file, or a quoted role name ('X', "X", `X`);
//   - an unquoted object key `X:` with X as above (outside strings);
//   - a quoted Facility id of a shipped file, or 'RANGES'.
// A line carrying the marker "not a Position id" (in a comment) is skipped: a string that only looks like one says so.
// ALLOW is the role vocabulary itself. PENDING holds the sites later slices remove (file -> count): a count may only
// fall, and a file that is clean must leave the list, so the list only shrinks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { ROLE_NAMES } = require('../src/efsp/authority/roles.js');

const SRC = path.join(import.meta.dirname, '../src/efsp');
// The client's EFSP panels (DES-ROLES §6 slice 4): its files are keyed 'panels/efsp/<rel>', which no server path is.
const CLIENT = path.join(import.meta.dirname, '../../crc-desktop/app/public/js/panels/efsp');
const CLIENT_PREFIX = 'panels/efsp/';
const CONFIG = path.join(import.meta.dirname, '../config');
const MARKER = 'not a Position id';
const ALLOW = {
  'authority/roles.js': 'the role vocabulary: the one place a role is written as a string',
  'panels/efsp/roles.js': 'the client mirror of the role vocabulary',
};
// file (relative to src/efsp, or 'panels/efsp/<rel>' for the client) -> [hits, the slice that removes them (docs/wip/DES-ROLES.md §6)]
const PENDING = {
  'ato/ato-board.js': [2, 5],            // the ATO import origin: 'TACTICAL', 'TAC_C2'
  'carrier/ato-bind.js': [1, 5],         // 'TACTICAL'
  'par-final.js': [1, 5],                // CARRIER_FACILITY = 'CARRIER'
  'stores.js': [2, 5],                   // facilities.get('CARRIER'), feedOrder('CARRIER', ...)
  'wire/families/carrier.js': [1, 5],    // facilityOf: () => 'CARRIER'
  'airspace/jurisdiction.js': [1, 6],    // FALLBACK_FACILITY_ID = 'CENTER'
  // The client (slice 4 extended the scan): the carrier panels assume one carrier Facility and its two lanes (slice 5,
  // DES-ROLES §4.3a); the derived Facility's id goes with the Facility kinds (slice 6, §4.3).
  'panels/efsp/airspace-draft.js': [1, 6],          // home !== 'RANGES'
  'panels/efsp/airspace-validate.js': [2, 6],       // usingFacilityId === 'RANGES', home !== 'RANGES'
  'panels/efsp/bay-views.js': [1, 5],               // a FINAL Strip afloat: facilityId !== 'CARRIER'
  'panels/efsp/carrier-checkin.js': [2, 5],         // getActingPositions('CARRIER')
  'panels/efsp/carrier-final-distance.js': [1, 5],  // facilityOfPosition(...) === 'CARRIER'
  'panels/efsp/carrier-menu-rules.js': [3, 5],      // the lanes 'CV_APP1', 'CV_APP2'
  'panels/efsp/carrier-panel.js': [2, 5],           // getActingPositions('CARRIER')
  'panels/efsp/carrier-send.js': [1, 5],            // getActingPositions('CARRIER')
  'panels/efsp/label-menu.js': [1, 5],              // getActingPositions('CARRIER')
  'panels/efsp/marshal-board-model.js': [4, 5],     // APPROACH_BUTTON keyed by lane id
  'panels/efsp/marshal-panel.js': [4, 5],           // the lanes, getActingPositions('CARRIER')
  'panels/efsp/marshal-picture.js': [2, 5],         // LANE_LETTER keyed by lane id
  'panels/efsp/strip-menu.js': [1, 5],              // getActingPositions('CARRIER')
};

const files = fs.readdirSync(CONFIG).filter(f => /^efsp-facility-.*\.json$/.test(f))
  .map(f => JSON.parse(fs.readFileSync(path.join(CONFIG, f), 'utf8')));
const POSITION_IDS = [...new Set(files.flatMap(f => f.positions))];
const FACILITY_IDS = [...new Set([...files.map(f => f.facility), 'RANGES'])];
const NAMES = [...new Set([...POSITION_IDS, ...ROLE_NAMES])];
const alt = (xs) => xs.map(x => x.replace(/[$]/g, '\\$&')).join('|');
const QUOTED = new RegExp(`(['"\`])(${alt([...NAMES, ...FACILITY_IDS])})\\1`, 'g');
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
const absOf = (rel) => rel.startsWith(CLIENT_PREFIX) ? path.join(CLIENT, rel.slice(CLIENT_PREFIX.length)) : path.join(SRC, rel);

function scan() {
  const byFile = {};
  const files = [
    ...walk(SRC).map(f => [f, path.relative(SRC, f)]),
    ...walk(CLIENT).map(f => [f, CLIENT_PREFIX + path.relative(CLIENT, f)]),
  ];
  for (const [f, relRaw] of files) {
    const rel = relRaw.split(path.sep).join('/');
    if (ALLOW[rel]) continue;
    const hits = hitsIn(fs.readFileSync(f, 'utf8'));
    if (hits.length) byFile[rel] = hits;
  }
  return byFile;
}

test('the scan reads its names from the shipped files and the role vocabulary', () => {
  for (const id of ['LC', 'CV_APP1', 'CV_APP2', 'TAC_C2', 'CTR']) assert.ok(POSITION_IDS.includes(id), id);
  assert.ok(NAMES.includes('CV_APP') && NAMES.includes('RANGE'));
  for (const f of ['INCIRLIK', 'CARRIER', 'CENTER', 'TACTICAL', 'RANGES']) assert.ok(FACILITY_IDS.includes(f), f);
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

test('no Position id or role string in crc-sync/src/efsp or the client\'s panels/efsp outside the allow-list and the pending list (DES-ROLES §2)', () => {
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
  for (const rel of [...Object.keys(ALLOW), ...Object.keys(PENDING)]) assert.ok(fs.existsSync(absOf(rel)), rel);
});
