import { test } from 'node:test';
import assert from 'node:assert/strict';

// The theater table (src/theaters.js) from the SOT's theaters/all answer (docs/wip/DES-SSOT-P05.md §5.4).
const { theaterTable, theaterTableOf } = await import('../src/theaters.js');
const { theatersAnswer } = await import('./helpers/reference-answers.mjs');

test('the record\'s tm.lon0 becomes tmCentralMeridianDeg', () => {
  assert.equal(theaterTable(theatersAnswer()).Syria.tmCentralMeridianDeg, 39);
  assert.deepEqual(Object.keys(theaterTable(theatersAnswer()).Syria.tm).sort(), ['fe', 'fn', 'k0', 'lon0'], 'the whole projection stays');
  const half = { state: 'OK', asOf: 't', value: [{ key: 'Kola', record: { utcOffsetHours: 3, tm: { lon0: 21 } } }] };
  assert.equal('tm' in theaterTable(half).Kola, false, 'an incomplete one does not');
});

test('there is no default transition altitude (D10): a record without one has none', () => {
  const table = theaterTable({ state: 'OK', asOf: 't', value: [{ key: 'Kola', record: { utcOffsetHours: 3 } }] });
  assert.deepEqual(Object.keys(table), ['Kola']);
  assert.equal(table.Kola.transitionAltFt, undefined);
  assert.equal(theaterTable(theatersAnswer()).Syria.transitionAltFt, 10000);
});

test('no answer, or a NONE: an empty table; an old answer still counts', () => {
  assert.deepEqual(theaterTable(null), {});
  assert.deepEqual(theaterTable({ state: 'NONE', reason: 'UNREACHABLE' }), {});
  assert.equal(theaterTable({ ...theatersAnswer(), old: true }).Syria.transitionAltFt, 10000);
});

test('theaterTableOf builds the table again only for a new answer', () => {
  let known = null;
  const table = theaterTableOf(() => known);
  assert.deepEqual(table(), {});
  known = theatersAnswer();
  const first = table();
  assert.equal(first.Syria.transitionAltFt, 10000);
  assert.equal(table(), first, 'the same answer: the same table');
  known = { state: 'OK', asOf: 't2', value: [{ key: 'Syria', record: { utcOffsetHours: 3, transitionAltFt: 12000 } }] };
  assert.equal(table().Syria.transitionAltFt, 12000);
});
