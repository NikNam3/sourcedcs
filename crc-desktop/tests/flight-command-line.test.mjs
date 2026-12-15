/* What a typed line means (STATE-MODEL-PLAN-S3 Task 9): command-line-model.js, pure. */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { freshGraph } from './helpers/fresh-graph.mjs';

const { readLine, matchWords, completeWord } = await freshGraph().import('panels/flight/command-line-model.js');

const strip = (id, hat, callsign, mine = true) => ({ id, hat, callsign, mine, dimmed: !mine });
const V = strip('f1', 'LC', 'VIPER11');
const C = strip('f2', 'LC', 'COLT21');
const words = [{ text: 'CTO 05', open: false, fact: 'surface' }, { text: 'TX ', open: true, fact: 'surface' }, { text: 'S', open: true, fact: 'speed' }];
const ends = (field, fieldName = '') => ({ name: `${fieldName}05`, id: `${field}/05`,
  subjects: [{ id: `${field}/05`, tokens: ['^RQD$', '^AUTO$'] }, { id: `${field}/05-23`, tokens: ['^OPEN$', '^CLSD$'] }] });
const read = (text, over = {}) => readLine(text, { strips: [V, C], selected: C, words, tokens: ['^CTO$', '^V\\d{4}$', '^\\d{3}$'], runways: [ends('LTAG')], ...over });

test('a callsign selects, with an entry behind it enters on that strip', () => {
  assert.deepEqual(read('v11'), { kind: 'select', strip: V });
  assert.deepEqual(read('VIPER11'), { kind: 'select', strip: V });
  assert.deepEqual(read('V11 caf'), { kind: 'entry', strip: V, text: 'CAF' });
  const two = [V, strip('f3', 'LC', 'VADER11')];
  assert.deepEqual(read('V11 CAF', { strips: two }), { kind: 'choose', strips: two, text: 'CAF' });
  assert.deepEqual(read('VIPER1', { strips: [V, strip('f4', 'LC', 'VIPER12')] }).kind, 'choose');
  assert.deepEqual(read('VIPER1', { strips: [strip('f5', 'LC', 'VIPER1'), V] }).strip.id, 'f5', 'the whole callsign is that flight');
});

test('one flight on two of my hats\' lists is no choice: the strip of the hat that holds it', () => {
  const other = strip('f1', 'AP', 'VIPER11', false);
  assert.deepEqual(read('V11', { strips: [other, V] }), { kind: 'select', strip: V });
});

test('a word the strip takes beats a callsign; a callsign beats what only looks like one', () => {
  const cto = strip('f9', 'LC', 'CTO1');
  assert.deepEqual(read('CTO', { strips: [cto, C] }), { kind: 'entry', strip: C, text: 'CTO' });
  assert.deepEqual(read('TX A B', { strips: [cto, C] }), { kind: 'entry', strip: C, text: 'TX A B' });
  assert.deepEqual(read('V1430'), { kind: 'entry', strip: C, text: 'V1430' });
  assert.deepEqual(read('240'), { kind: 'entry', strip: C, text: '240' });
  assert.deepEqual(read('CTO', { selected: null }), { kind: 'none' });
  assert.deepEqual(read('  '), { kind: 'none' });
});

test('a runway name with a word goes to the place whose word it is; two fields with that end are a choice', () => {
  assert.deepEqual(read('05 rqd'), { kind: 'place', placeId: 'LTAG/05', text: 'RQD' });
  assert.deepEqual(read('05 CLSD'), { kind: 'place', placeId: 'LTAG/05-23', text: 'CLSD' });
  const two = { runways: [ends('LTAN', 'LTAN '), ends('LTAZ', 'LTAZ ')] };
  assert.deepEqual(read('05 RQD', two), { kind: 'choose', entries: ['LTAN/05 RQD', 'LTAZ/05 RQD'] });
  assert.deepEqual(read('LTAZ/05 RQD', two), { kind: 'place', placeId: 'LTAZ/05', text: 'RQD' });
});

test('the words that go on from the typed text; one with more than two endings is shown once until it is typed', () => {
  const ws = ['FC GC', 'FC LC', 'VS ', 'DCT TARSU', 'DCT KEMER', 'DCT MANAZ', 'DVIA'].map(text => ({ text, open: text.endsWith(' '), fact: 'x' }));
  const texts = (t) => matchWords(t, ws).map(w => w.text);
  assert.deepEqual(texts(''), []);
  assert.deepEqual(texts('d'), ['DCT ', 'DVIA']);
  assert.equal(matchWords('D', ws)[0].open, true);
  assert.deepEqual(texts('DCT '), ['DCT TARSU', 'DCT KEMER', 'DCT MANAZ']);
  assert.deepEqual(texts('DCT K'), ['DCT KEMER']);
  assert.deepEqual(texts('F'), ['FC GC', 'FC LC']);
  assert.deepEqual(texts('DVIA'), [], 'typed whole: nothing to offer');
});

test('a bare word with exactly one closed ending takes it', () => {
  assert.equal(completeWord('CTO', words), 'CTO 05');
  assert.equal(completeWord('TX', words), 'TX');
  const two = [{ text: 'FC GC' }, { text: 'FC LC' }];
  assert.equal(completeWord('FC', two), 'FC');
  assert.equal(completeWord('CL', [{ text: 'CL' }, { text: 'CL X' }]), 'CL', 'the word itself is valid');
  assert.equal(completeWord('V', [{ text: 'VA 05' }]), 'V', 'another word is no ending');
});
