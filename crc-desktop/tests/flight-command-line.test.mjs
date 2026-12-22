/* What a typed line means (STATE-MODEL-PLAN-S3 Task 9): command-line-model.js, pure. */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { freshGraph } from './helpers/fresh-graph.mjs';

const { readLine, matchWords, matchLine, completeWord, completeLine } = await freshGraph().import('panels/flight/command-line-model.js');

const strip = (id, hat, callsign, mine = true) => ({ id, hat, callsign, mine, dimmed: !mine });
const V = strip('f1', 'LC', 'VIPER11');
const C = strip('f2', 'LC', 'COLT21');
const words = [{ text: 'TO 05', open: false, fact: 'surface' }, { text: 'T ', open: true, fact: 'surface' }, { text: 'S', open: true, fact: 'speed' }];
const ends = (field, fieldName = '') => ({ name: `${fieldName}05`, id: `${field}/05`,
  subjects: [{ id: `${field}/05`, tokens: ['^HFR$', '^X HFR$'] }, { id: `${field}/05-23`, tokens: ['^OPEN$', '^CLSD$'] }] });
const read = (text, over = {}) => readLine(text, { strips: [V, C], selected: C, words, tokens: ['^TO$', '^X TO$', '^VOID$', '^\\d{3}$'], runways: [ends('LTAG')], isArea: (w) => ['MOAE', 'W-12', '05', 'TO1'].includes(w), ...over });

test('a callsign selects, with an entry behind it enters on that strip', () => {
  assert.deepEqual(read('v11'), { kind: 'select', strip: V });
  assert.deepEqual(read('VIPER11'), { kind: 'select', strip: V });
  assert.deepEqual(read('V11 c'), { kind: 'entry', strip: V, text: 'C' });
  const two = [V, strip('f3', 'LC', 'VADER11')];
  assert.deepEqual(read('V11 C', { strips: two }), { kind: 'choose', strips: two, text: 'C' });
  assert.deepEqual(read('VIPER1', { strips: [V, strip('f4', 'LC', 'VIPER12')] }).kind, 'choose');
  assert.deepEqual(read('VIPER1', { strips: [strip('f5', 'LC', 'VIPER1'), V] }).strip.id, 'f5', 'the whole callsign is that flight');
});

test('one flight on two of my hats\' lists is no choice: the strip of the hat that holds it', () => {
  const other = strip('f1', 'AP', 'VIPER11', false);
  assert.deepEqual(read('V11', { strips: [other, V] }), { kind: 'select', strip: V });
});

test('a word the strip takes beats a callsign; a callsign beats what only looks like one', () => {
  const cto = strip('f9', 'LC', 'TO1');
  assert.deepEqual(read('TO', { strips: [cto, C] }), { kind: 'entry', strip: C, text: 'TO' });
  assert.deepEqual(read('T A B', { strips: [cto, C] }), { kind: 'entry', strip: C, text: 'T A B' });
  assert.deepEqual(read('VOID 1430'), { kind: 'entry', strip: C, text: 'VOID 1430' });
  assert.deepEqual(read('240'), { kind: 'entry', strip: C, text: '240' });
  assert.deepEqual(read('X TO', { strips: [strip('f9', 'LC', 'XTO1'), C] }), { kind: 'entry', strip: C, text: 'X TO' });
  assert.deepEqual(read('KEMER'), { kind: 'entry', strip: C, text: 'KEMER' }, 'a name nothing here knows is the server\'s to judge');
  assert.deepEqual(read('TO', { selected: null }), { kind: 'none' });
  assert.deepEqual(read('  '), { kind: 'none' });
});

test('a runway name with a word goes to the place whose word it is; two fields with that end are a choice', () => {
  assert.deepEqual(read('05 hfr'), { kind: 'place', placeId: 'LTAG/05', text: 'HFR' });
  assert.deepEqual(read('05 x hfr'), { kind: 'place', placeId: 'LTAG/05', text: 'X HFR' });
  assert.deepEqual(read('05 CLSD'), { kind: 'place', placeId: 'LTAG/05-23', text: 'CLSD' });
  const two = { runways: [ends('LTAN', 'LTAN '), ends('LTAZ', 'LTAZ ')] };
  assert.deepEqual(read('05 HFR', two), { kind: 'choose', entries: ['LTAN/05 HFR', 'LTAZ/05 HFR'] });
  assert.deepEqual(read('LTAZ/05 HFR', two), { kind: 'place', placeId: 'LTAZ/05', text: 'HFR' });
});

test('the words that go on from the typed text; one with more than two endings is shown once until it is typed', () => {
  const ws = ['HO GC', 'HO LC', 'VS ', 'ILS 05', 'ILS 23', 'ILS 18', 'IN ', 'X TO', 'X ILS', 'MA'].map(text => ({ text, open: text.endsWith(' '), fact: 'x' }));
  const texts = (t) => matchWords(t, ws).map(w => w.text);
  assert.deepEqual(texts(''), []);
  assert.deepEqual(texts('i'), ['ILS ', 'IN ']);
  assert.equal(matchWords('I', ws)[0].open, true);
  assert.deepEqual(texts('ILS '), ['ILS 05', 'ILS 23', 'ILS 18']);
  assert.deepEqual(texts('ILS 2'), ['ILS 23']);
  assert.deepEqual(texts('X'), ['X TO', 'X ILS']);
  assert.deepEqual(texts('MA'), [], 'typed whole: nothing to offer');
});

test('a bare word with exactly one closed ending takes it', () => {
  assert.equal(completeWord('TO', words), 'TO 05');
  assert.equal(completeWord('T', words), 'T');
  const two = [{ text: 'HO GC' }, { text: 'HO LC' }];
  assert.equal(completeWord('HO', two), 'HO');
  assert.equal(completeWord('H', [{ text: 'H', open: true }, { text: 'H KEMER' }]), 'H KEMER', 'the start of a heading is no word yet');
  assert.equal(completeWord('L', [{ text: 'L', open: true }, { text: 'LD 05' }]), 'L', 'a landing clearance never comes from the start of a turn');
  assert.equal(completeWord('X', [{ text: 'X ILS' }]), 'X', 'what is cancelled is always said');
  assert.equal(completeWord('CL', [{ text: 'CL' }, { text: 'CL X' }]), 'CL', 'the word itself is valid');
  assert.equal(completeWord('V', [{ text: 'VA 05' }]), 'V', 'another word is no ending');
});

test('a word is found by what it means: three letters of it, behind the words that start so', () => {
  const ws = ['MA', 'ILS 05', 'X ILS', 'MISC', 'T ', 'L', 'LD 05', '240'].map(text => ({ text, open: /^(T |L)$/.test(text), fact: 'x' }));
  const texts = (t) => matchWords(t, ws).map(w => w.text);
  assert.deepEqual(texts('mis'), ['MISC', 'MA']);
  assert.deepEqual(texts('taxi'), ['T ']);
  assert.deepEqual(texts('missed app'), ['MA']);
  assert.deepEqual(texts('appr'), ['MA', 'ILS 05', 'X ILS']);
  assert.deepEqual(texts('mi'), ['MISC'], 'two letters are no meaning');
  assert.deepEqual(texts('issed'), [], 'a word of the meaning from its start');
});

const PARTS = [{ before: 'L090 ', words: [{ text: '060 S210', open: false }, { text: '060 LTAG', open: false }] },
  { before: 'L090 060 ', words: [{ text: 'S', open: true }, { text: 'TO 05', open: false }, { text: 'ILS 05', open: false }, { text: 'MA', open: false }] }];

test('behind finished words: what the last action goes on with, then the next one, each chip the whole line (H290)', () => {
  const lines = (t) => matchLine(t, PARTS).map(w => w.before + w.text);
  assert.deepEqual(lines('l090  060 '), ['L090 060 S210', 'L090 060 LTAG'], 'nothing of a next action typed: none is offered');
  assert.deepEqual(lines('L090 060 s'), ['L090 060 S210'], 'the same line is offered once');
  assert.deepEqual(lines('L090 060 I'), ['L090 060 ILS 05']);
  assert.deepEqual(lines('L090 060 appr'), ['L090 060 ILS 05', 'L090 060 MA'], 'by its meaning too');
  assert.deepEqual(lines('R180 060 I'), [], 'words for another line are no words for this one');
});

test('the last word of a line takes its one ending as a word alone does', () => {
  assert.equal(completeLine('L090 060 TO', PARTS), 'L090 060 TO 05');
  assert.equal(completeLine('R180 TO', PARTS), 'R180 TO');
  assert.equal(completeLine('TO', [{ before: '', words }]), 'TO 05');
});

test('an airspace\'s name with a word is the area\'s, selected strip or not; behind ENT it is the strip\'s', () => {
  assert.deepEqual(read('moae hot'), { kind: 'area', text: 'MOAE HOT' });
  assert.deepEqual(read('W-12  cold @2015', { selected: null }), { kind: 'area', text: 'W-12 COLD @2015' });
  assert.deepEqual(read('MOAE'), { kind: 'none' }, 'the name alone asks for nothing');
  assert.deepEqual(read('ENT MOAE', { tokens: ['^ENT$'] }), { kind: 'entry', strip: C, text: 'ENT MOAE' });
  assert.deepEqual(read('V11 ENT MOAE'), { kind: 'entry', strip: V, text: 'ENT MOAE' });
  assert.equal(read('05 HFR').kind, 'place', 'a runway goes before an area');
  assert.equal(read('TO1 HOT', { strips: [strip('f9', 'LC', 'TO1')] }).kind, 'area', 'an area before a callsign');
});

test('an area\'s words are found by its name too', () => {
  const ws = [['MOAE HOT', 'MOA EAST'], ['MOAN HOT', 'MOA NORTH'], ['W-12 COLD', 'W-12']].map(([text, note]) => ({ text, open: false, fact: 'area', note }));
  const texts = (t) => matchWords(t, ws).map(w => w.text);
  assert.deepEqual(texts('moa'), ['MOAE HOT', 'MOAN HOT']);
  assert.deepEqual(texts('MOAE'), ['MOAE HOT']);
  assert.deepEqual(texts('north'), ['MOAN HOT']);
});
