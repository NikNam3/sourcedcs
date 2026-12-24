/* What a scope draws for a Position when several Centers have sectors (panels/efsp/scope-symbol.js; crc-sync docs/adr/0198). */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyEfspSnapshot } from '../app/public/js/panels/efsp/efsp-state.js';
import { scopeSymbolOf } from '../app/public/js/panels/efsp/scope-symbol.js';

const center = (facilityId, displayOrder, ids) => ({ facilityId, displayOrder, positions: ids.map(positionId => ({ positionId })), combinesWith: {} });
applyEfspSnapshot({
  positions: [],
  facilityTopology: [center('SOUTH', 1, ['S14L', 'S15L']), center('NORTH', 2, ['N15L']), { facilityId: 'FIELD', displayOrder: 3, positions: [{ positionId: 'AP' }] }],
  positionLetters: { SOUTH: { S14L: '14L', S15L: '15L' }, NORTH: { N15L: '15L' }, FIELD: { AP: 'A' } },
});

test('a sector is its number to its own Center, its whole id to everybody else', () => {
  assert.equal(scopeSymbolOf('S15L', ['S14L']), '15L');
  assert.equal(scopeSymbolOf('S15L', ['S14L', 'AP']), '15L');
  assert.equal(scopeSymbolOf('N15L', ['S14L']), 'N15L');
  assert.equal(scopeSymbolOf('S15L', ['AP']), 'S15L');
});

test('who works two Centers sees both with their letters', () => {
  assert.deepEqual(['S15L', 'N15L'].map(p => scopeSymbolOf(p, ['S14L', 'N15L'])), ['S15L', 'N15L']);
});

test('a Position that is no sector keeps its letter; one without a letter has none', () => {
  assert.equal(scopeSymbolOf('AP', ['S14L']), 'A');
  assert.equal(scopeSymbolOf('XX', ['S14L']), null);
});
