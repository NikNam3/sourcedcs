/* Which held Position a controller acts as when nothing on the Strip names one (DES-ROLES §8b, ROLES-PLAN-S6 C4a): the
   preferred one when held (the Strip's owner); else the Position tab the controller clicked, when held at that Facility;
   else the only held Position there; else a refusal naming the choice. Never "the first held". */
import test from 'node:test';
import assert from 'node:assert/strict';
import { pickActing } from '../app/public/js/panels/efsp/acting-pick.js';

test('the preferred Position, when held, wins over a clicked tab', () => {
  assert.deepEqual(pickActing({ held: ['GC', 'LC'], prefer: 'LC', clicked: 'GC' }), { positionId: 'LC' });
});

test('a preferred Position not held does not count', () => {
  assert.deepEqual(pickActing({ held: ['GC'], prefer: 'LC' }), { positionId: 'GC' });
});

test('the clicked tab, when held there', () => {
  assert.deepEqual(pickActing({ held: ['GC', 'LC'], clicked: 'GC' }), { positionId: 'GC' });
});

test('a clicked tab held elsewhere (another Facility) is not one of these', () => {
  const r = pickActing({ held: ['GC', 'LC'], clicked: 'CTR' });
  assert.equal(r.positionId, undefined);
  assert.deepEqual(r.choices, ['GC', 'LC']);
  assert.match(r.refused, /GC and LC/);
});

test('the only held Position', () => {
  assert.deepEqual(pickActing({ held: ['AP'] }), { positionId: 'AP' });
});

test('two held and no tab clicked: a refusal naming both, nothing picked', () => {
  const r = pickActing({ held: ['GC', 'LC'] });
  assert.equal(r.positionId, undefined);
  assert.deepEqual(r.choices, ['GC', 'LC']);
  assert.equal(typeof r.refused, 'string');
});

test('none held: a refusal with no choices', () => {
  const r = pickActing({ held: [] });
  assert.deepEqual(r.choices, []);
  assert.equal(typeof r.refused, 'string');
  assert.deepEqual(pickActing({}).choices, []);
});
