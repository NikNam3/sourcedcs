// The strip client and the PAR panel (panels/par/, crc-sync docs/adr/0190) hold no ATC rule (H197; docs/wip/DES-STATE-MODEL.md §7; docs/adr/0178). What a fact's state means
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
const { FLIGHT_FACTS, PLACE_FACTS, SHIP_AIRCRAFT_FACTS } = require('../../crc-sync/src/flight/facts/index.js');
const { claimsOf } = require('../../crc-sync/src/flight/grammar/index.js');
const { headed } = require('../../crc-sync/src/flight/grammar/words.js');

const DIR = path.join(CLIENT_JS, 'panels/flight');
const PAR_DIR = path.join(CLIENT_JS, 'panels/par');
const DISPLAY_MAPS = ['fact-text.js', 'strip-marks.js', 'word-notes.js'];
const ALLOW = {
  'field-editor.js': [['C VIA', 'VIA', 'DCT', 'H'], 'the route is edited whole, so its word goes in front; a number in a label\'s heading field is a heading'],
  'new-strip.js': [['VFR', 'IFR'], 'the two rules a new strip is made with, an argument of flight-create'],
  'strip-actions.js': [['CI'], 'what the CI button sends'],
  'strip-menu.js': [['UN', 'SB'], 'the key shown beside Unable and Stand by'],
  'strip-model.js': [['TAXI'], 'the label of the taxi cell'],
  'strip-view.js': [['CI', 'ROUTE'], 'the CI button, and the label of an empty route line'],
};

const STATES = new Set([FLIGHT_FACTS, PLACE_FACTS, SHIP_AIRCRAFT_FACTS].flatMap(facts => Object.values(facts).flatMap(f => f.states)));

/** Comments blanked: whole-line and trailing `//`, and block comments. Newlines kept. */
const withoutComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' ')).replace(/(^|[\s;,{(])\/\/.*$/gm, '$1');

/** Is this quoted text a fact state, or does it begin with a word the grammar takes on a flight, a place or a ship aircraft? */
function isAtc(text) {
  if (STATES.has(text)) return true;
  const [head] = headed(text.split(/\s+/));
  return head !== '' && ['flight', 'place', 'shipAircraft'].some(kind => claimsOf(head, kind).length > 0);
}

/** @returns {{ line: number, text: string }[]} the quoted ATC words of a source; of a template, its text before the first `${` */
function hitsIn(src) {
  return withoutComments(src).split('\n').flatMap((code, i) => [...code.matchAll(/(['"`])((?:(?!\1)[^\\]|\\.)*)\1/g)]
    .map(m => ({ line: i + 1, text: m[2].replace(/\$\{.*/, '').trim() })).filter(h => isAtc(h.text)));
}

const FILES = fs.readdirSync(DIR).filter(f => f.endsWith('.js') && !DISPLAY_MAPS.includes(f));
const HITS = Object.fromEntries(FILES.map(f => [f, hitsIn(fs.readFileSync(path.join(DIR, f), 'utf8'))]));
const PAR_FILES = fs.readdirSync(PAR_DIR).filter(f => f.endsWith('.js'));
/** Quoted text of the PAR panel that the grammar would also take, none of it an entry: digits of SVG and data attributes. */
const PAR_ALLOW = {
  'par-header.js': [['0', '1'], 'a heading\'s padding digit; a data flag'],
  'par-model.js': [['0'], 'a heading\'s padding digit, a level vertical speed'],
  'par-panel.js': [['1'], 'a data flag'],
  'par-readout.js': [['VS'], 'the readout label of the vertical speed, not the visual separation word'],
  'par-scope.js': [['0 0', '1', '5 4'], 'an SVG viewBox origin, a data flag, a dash pattern'],
};

test('the scan sees a fact state, a typed word and an entry, and no comment', () => {
  const hits = hitsIn(["if (f.state === 'TAXIING') {}", 'send("TO 05");', 'send(`VOID ${at}`);', "send('X ILS');", "open('05 CLSD', 'CLSD');",
    "// a 'LUAW' in a comment", "const label = 'Drop strip';"].join('\n'));
  assert.deepEqual(hits.map(h => h.text), ['TAXIING', 'TO 05', 'VOID', 'X ILS', '05 CLSD', 'CLSD']);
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

test('no file of the PAR panel quotes a fact state or a typed word: its words come with the frame (ADR 0190)', () => {
  assert.ok(PAR_FILES.length >= 7, PAR_FILES.join(', '));
  const hits = Object.fromEntries(PAR_FILES.map(f => [f, hitsIn(fs.readFileSync(path.join(PAR_DIR, f), 'utf8'))]));
  const bad = PAR_FILES.flatMap(f => hits[f].filter(h => !(PAR_ALLOW[f]?.[0] ?? []).includes(h.text)).map(h => `${f}:${h.line} '${h.text}'`));
  assert.deepEqual(bad, [], 'read the word from the par-picture frame');
  for (const [file, [words]] of Object.entries(PAR_ALLOW)) {
    for (const word of words) assert.ok(hits[file]?.some(h => h.text === word), `${file} no longer quotes '${word}'`);
  }
});
