/* What a scope draws for a Position when several Centers have sectors (panels/efsp/scope-symbol.js; crc-sync docs/adr/0198). */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyEfspSnapshot } from '../app/public/js/panels/efsp/efsp-state.js';
import { scopeSymbolOf, targetLetterOf } from '../app/public/js/panels/efsp/scope-symbol.js';

const center = (facilityId, displayOrder, ids) => ({ facilityId, displayOrder, positions: ids.map(positionId => ({ positionId })), combinesWith: {} });
applyEfspSnapshot({
  positions: [],
  facilityTopology: [center('SOUTH', 1, ['LTAA14L', 'LTAA15L']), center('NORTH', 2, ['LCCC15L']), { facilityId: 'FIELD', displayOrder: 3, positions: [{ positionId: 'AP' }] },
    { facilityId: 'OTHER', displayOrder: 4, positions: [{ positionId: 'OT_AP' }, { positionId: 'OT_LC' }] }],
  positionLetters: { SOUTH: { LTAA14L: '14L', LTAA15L: '15L' }, NORTH: { LCCC15L: '15L' }, FIELD: { AP: 'A' }, OTHER: { OT_AP: 'KA', OT_LC: 'KT' } },
});

test('a sector is its number to its own Center, its whole id to everybody else', () => {
  assert.equal(scopeSymbolOf('LTAA15L', ['LTAA14L']), '15L');
  assert.equal(scopeSymbolOf('LTAA15L', ['LTAA14L', 'AP']), '15L');
  assert.equal(scopeSymbolOf('LCCC15L', ['LTAA14L']), 'LCCC15L');
  assert.equal(scopeSymbolOf('LTAA15L', ['AP']), 'LTAA15L');
});

test('who works two Centers sees both with their letters', () => {
  assert.deepEqual(['LTAA15L', 'LCCC15L'].map(p => scopeSymbolOf(p, ['LTAA14L', 'LCCC15L'])), ['LTAA15L', 'LCCC15L']);
});

test('a Position that is no sector keeps its letter; one without a letter has none', () => {
  assert.equal(scopeSymbolOf('AP', ['LTAA14L']), 'A');
  assert.equal(scopeSymbolOf('XX', ['LTAA14L']), null);
});

test('the target has room for one letter: C for a sector, the Facility for one elsewhere, the Position for who works there', () => {
  assert.deepEqual(['LTAA15L', 'LCCC15L', 'AP', 'XX'].map(p => targetLetterOf(p, ['AP', 'LTAA14L'])), ['C', 'C', 'A', null]);
  assert.equal(targetLetterOf('OT_AP', ['AP']), 'K');
  assert.equal(targetLetterOf('OT_AP', ['OT_LC']), 'A');
});
