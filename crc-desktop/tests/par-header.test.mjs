/* The PAR panel's header (panels/par/par-header.js; crc-sync docs/adr/0190): the entry text from the frame's words, read
 * only without a hat the server lets write, the chips. */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as H from '../app/public/js/panels/par/par-header.js';

const value = (key, v, word, set = false, def = v) => ({ key, word, clearWord: `X ${word}`, value: v, default: def, set });
const approach = (over = {}) => ({
  id: 'LTAG/05', field: 'LTAG', inUse: null, courseMagneticDeg: 48, daFt: 438,
  values: [value('tdzeFt', 238, 'TDZE'), value('tchFt', 50, 'TCH'), value('dhFt', 200, 'DH'), value('gpaDeg', 3.06, 'GPA', true, 3)],
  flights: [], others: [], ...over,
});

test('the entry is `<word> <typed>` from the frame\'s word; an empty field sends the clear word', () => {
  const [tdze, , , gpa] = H.valueCells(approach(), { hat: 'P', reason: '' });
  assert.equal(H.entryText(gpa, ' 3.1 '), 'GPA 3.1');
  assert.equal(H.entryText(tdze, '240'), 'TDZE 240');
  assert.equal(H.entryText(gpa, ''), 'X GPA');
});

test('the cells: the angle to two places, feet whole; a set value says the file\'s in its tooltip; DA and CRS shown, never typed', () => {
  const cells = H.valueCells(approach(), { hat: 'P', reason: '' });
  assert.deepEqual(cells.map(c => [c.word, c.text, c.set, c.editable]), [['TDZE', '238', false, true], ['TCH', '50', false, true], ['DH', '200', false, true], ['GPA', '3.06', true, true]]);
  assert.equal(cells[3].title, 'file 3.00');
  assert.deepEqual(H.fixedCells(approach()).map(c => [c.label, c.text]), [['DA', '438'], ['CRS', '048']]);
  assert.deepEqual(H.fixedCells(approach({ daFt: null, courseMagneticDeg: null })).map(c => c.text), ['—', '—']);
});

test('read only without a hat the server lets write parApproach: the reason is the tooltip', () => {
  const options = { 'LTAG/05': { AP: { parApproach: { writable: false, reason: 'LTAG: no PAR works the field' } }, PAR: { parApproach: { writable: true } } } };
  const optionsAt = (id, hat) => options[id]?.[hat] ?? null;
  assert.deepEqual(H.valueEditor('LTAG/05', ['AP', 'PAR'], optionsAt), { hat: 'PAR', reason: '' });
  const ro = H.valueEditor('LTAG/05', ['AP'], optionsAt);
  assert.deepEqual(ro, { hat: null, reason: 'LTAG: no PAR works the field' });
  const cells = H.valueCells(approach(), ro);
  assert.ok(cells.every(c => !c.editable));
  assert.equal(cells[0].title, 'LTAG: no PAR works the field');
});

test('the dropdown: approaches as `05 LTAG`, the one in use marked, the others with their flights, which are counted; flight chips only when more than one', () => {
  const list = [approach(), approach({ id: 'LTAG/23', inUse: true })];
  assert.deepEqual(H.approachOptions(list, 'LTAG/05'), [{ id: 'LTAG/05', text: '05 LTAG' }, { id: 'LTAG/23', text: '23 LTAG · IN USE' }]);
  const elsewhere = [approach({ flights: [{ flightId: 'f1' }] }), approach({ id: 'LTAN/19', field: 'LTAN', flights: [{ flightId: 'f2' }] })];
  const nameOf = (id) => ({ f1: 'VIPER41', f2: 'VIPER42' })[id];
  assert.deepEqual(H.approachOptions(elsewhere, 'LTAG/05', nameOf).map(c => c.text), ['05 LTAG', '19 LTAN VIPER42'], 'who waits at the other one');
  assert.deepEqual(H.flightsElsewhere(elsewhere, 'LTAG/05', nameOf), ['19 LTAN VIPER42']);
  const one = approach({ flights: [{ flightId: 'f1' }] });
  assert.deepEqual(H.flightChips(one, 'f1', () => 'VIPER41'), []);
  const two = approach({ flights: [{ flightId: 'f1' }, { flightId: 'f2' }] });
  assert.deepEqual(H.flightChips(two, 'f2', (id) => ({ f1: 'VIPER41', f2: 'VIPER42' })[id]),
    [{ flightId: 'f1', text: 'VIPER41', shown: false }, { flightId: 'f2', text: 'VIPER42', shown: true }]);
});
