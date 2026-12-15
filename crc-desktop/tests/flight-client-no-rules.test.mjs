// The strip client holds no ATC rule (H197; docs/wip/DES-STATE-MODEL.md §7; docs/adr/0178). What a fact's state means
// and which words are typed is crc-sync's, so a file of panels/flight/ quotes neither a fact state nor a typed word: a
// condition on `'TAXIING'` would be a rule, a hand-written `'TO 05'` a second grammar. The states and the words are read
// from crc-sync's registries, so a new one is guarded the day it is added.
// Three files are the display maps (a state as strip text, a mark, a tooltip) and are not scanned. ALLOW holds the words
// the others need, per file, each with its reason; a word that no longer occurs there must leave the list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { CLIENT_JS } from './helpers/mirror-source.mjs';

const require = createRequire(import.meta.url);
const { FLIGHT_FACTS, PLACE_FACTS } = require('../../crc-sync/src/flight/facts/index.js');
const { claimsOf } = require('../../crc-sync/src/flight/grammar/index.js');
const { headed } = require('../../crc-sync/src/flight/grammar/words.js');

const DIR = path.join(CLIENT_JS, 'panels/flight');
const DISPLAY_MAPS = ['fact-text.js', 'strip-marks.js', 'word-notes.js'];
const ALLOW = {
  'field-editor.js': [['C VIA', 'VIA', 'DCT', 'CI'], 'the route is edited whole, so its word goes in front; CI has its own button'],
  'new-strip.js': [['VFR', 'IFR'], 'the two rules a new strip is made with, an argument of flight-create'],
  'strip-actions.js': [['CI'], 'what the CI button sends'],
  'strip-menu.js': [['UN', 'SB'], 'the key shown beside Unable and Stand by'],
  'strip-model.js': [['FC'], 'the label of the handoff field'],
  'strip-view.js': [['CI', 'ROUTE'], 'the CI button, and the label of an empty route line'],
};

const STATES = new Set([FLIGHT_FACTS, PLACE_FACTS].flatMap(facts => Object.values(facts).flatMap(f => f.states)));

/** Comments blanked: whole-line and trailing `//`, and block comments. Newlines kept. */
const withoutComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' ')).replace(/(^|[\s;,{(])\/\/.*$/gm, '$1');

/** Is this quoted text a fact state, or does it begin with a word the grammar takes on a flight or a place? */
function isAtc(text) {
  if (STATES.has(text)) return true;
  const [head] = headed(text.split(/\s+/));
  return head !== '' && (claimsOf(head).length > 0 || claimsOf(head, true).length > 0);
}

/** @returns {{ line: number, text: string }[]} the quoted ATC words of a source; of a template, its text before the first `${` */
function hitsIn(src) {
  return withoutComments(src).split('\n').flatMap((code, i) => [...code.matchAll(/(['"`])((?:(?!\1)[^\\]|\\.)*)\1/g)]
    .map(m => ({ line: i + 1, text: m[2].replace(/\$\{.*/, '').trim() })).filter(h => isAtc(h.text)));
}

const FILES = fs.readdirSync(DIR).filter(f => f.endsWith('.js') && !DISPLAY_MAPS.includes(f));
const HITS = Object.fromEntries(FILES.map(f => [f, hitsIn(fs.readFileSync(path.join(DIR, f), 'utf8'))]));

test('the scan sees a fact state, a typed word and an entry, and no comment', () => {
  const hits = hitsIn(["if (f.state === 'TAXIING') {}", 'send("TO 05");', 'send(`VOID ${at}`);', "send('X ILS');", "open('05 CLSD', 'CLSD');",
    "// a 'LUAW' in a comment", "const label = 'Drop strip';"].join('\n'));
  assert.deepEqual(hits.map(h => h.text), ['TAXIING', 'TO 05', 'VOID', 'X ILS', 'CLSD']);
});

test('no file of the strip panel quotes a fact state or a typed word outside the display maps', () => {
  assert.ok(FILES.length > 15);
  const bad = FILES.flatMap(f => HITS[f].filter(h => !(ALLOW[f]?.[0] ?? []).includes(h.text)).map(h => `${f}:${h.line} '${h.text}'`));
  assert.deepEqual(bad, [], 'ask the server (options, flight-suggest) or put the text in a display map');
});

test('every exception still occurs in its file', () => {
  for (const [file, [words]] of Object.entries(ALLOW)) {
    for (const word of words) assert.ok(HITS[file]?.some(h => h.text === word), `${file} no longer quotes '${word}'`);
  }
  for (const file of DISPLAY_MAPS) assert.ok(fs.existsSync(path.join(DIR, file)), file);
});
