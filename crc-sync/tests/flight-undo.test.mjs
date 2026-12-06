// Undo (STATE-MODEL-PLAN-S1 Task 14; docs/wip/DES-STATE-MODEL.md §5.3, §7, §11; H95, H211): the inverse of a
// controller's own item with all its effects, all or nothing. Review Focus 5 (`undo is all or nothing`) is here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { deepFreeze } from './helpers/flight-kit.mjs';
import { engineWorld, engineCtx, entry, relEntry, event, answer, step, undoStep, onlyOpen, factIs } from './helpers/flight-engine-world.mjs';

const require = createRequire(import.meta.url);
const { undo } = require('../src/flight/engine/undo.js');

/** undo, which must refuse with `code` and leave the world as it was. */
function undoRefused(world, item, hat, ctx, code) {
  const before = structuredClone(world);
  const got = undo(deepFreeze(world), deepFreeze(item), hat, ctx);
  assert.equal(got.refusal, code, JSON.stringify(got));
  assert.deepStrictEqual(world, before);
  return got;
}

const onSid = () => engineWorld({ f1: { control: ['HELD', { holder: 'AP' }], surface: ['AIRBORNE'],
  lateral: ['ROUTE', { route: [], sid: 'TARSU1' }, 2], vertical: ['CLIMB_VIA', { alt: 120 }, 1] } });

test('undo restores a heading and its SID effect as one (DES §7, H211; 4-3-2 c 1 (a))', () => {
  const ctx = engineCtx();
  const w0 = onSid();
  const fh = step(w0, entry(w0, 'AP', 'f1', 'lateral', 'heading', { heading: 90 }), ctx);
  factIs(fh.world, 'f1', 'lateral', 'VECTORED', { heading: 90, sid: null });
  factIs(fh.world, 'f1', 'vertical', 'ASSIGNED', { alt: 120 });
  const un = undoStep(fh.world, fh.item, 'AP', ctx);
  assert.deepStrictEqual(un.world, w0);
  assert.deepStrictEqual([un.item.source, un.item.hat, un.item.cause, un.item.at], ['controller', 'AP', { undo: fh.item.id }, 1000]);
  assert.notEqual(un.item.id, fh.item.id);
  assert.deepStrictEqual(un.item.changes.map(c => [c.ref, c.from, c.to]).sort(),
    fh.item.changes.map(c => [c.ref, c.to, c.from]).sort());
});

test('undo by another hat, or of an item no controller typed, is NOT_UNDOABLE (DES §7: an event has no inverse)', () => {
  const ctx = engineCtx();
  const w0 = onSid();
  const fh = step(w0, entry(w0, 'AP', 'f1', 'lateral', 'heading', { heading: 90 }), ctx);
  undoRefused(fh.world, fh.item, 'LC', ctx, 'NOT_UNDOABLE');
  const ev = step(w0, event('f1', 'frequency', 'lost', { cause: 'noContact' }), ctx);
  undoRefused(ev.world, ev.item, 'AP', ctx, 'NOT_UNDOABLE');
});

test('a later entry on a fact the item changed makes the undo UNDO_SUPERSEDED (H95)', () => {
  const ctx = engineCtx();
  const w0 = onSid();
  const fh = step(w0, entry(w0, 'AP', 'f1', 'lateral', 'heading', { heading: 90 }), ctx);
  const alt = step(fh.world, entry(fh.world, 'AP', 'f1', 'vertical', 'maintain', { alt: 100 }), ctx);
  const got = undoRefused(alt.world, fh.item, 'AP', ctx, 'UNDO_SUPERSEDED');
  assert.match(got.detail, /vertical/);
  // undone once, the item cannot be undone again
  const un = undoStep(fh.world, fh.item, 'AP', ctx);
  undoRefused(un.world, fh.item, 'AP', ctx, 'UNDO_SUPERSEDED');
});

test('undo is all or nothing (Review Focus 5): the join, then the split by another hat; undo of the join is UNDO_SUPERSEDED', () => {
  const ctx = engineCtx();
  const w0 = engineWorld({ f1: { control: ['HELD', { holder: 'AP' }], surface: ['AIRBORNE'] }, f2: { control: ['HELD', { holder: 'AP' }] } });
  const join = step(w0, relEntry(w0, 'AP', 'f1', 'formation', 'join', { members: ['f2'], type: 'STANDARD' }), ctx);
  const [formation] = Object.values(join.world.relations);
  // AP hands the formation to LC (H205: FC, accept, check-in)
  const fc = step(join.world, entry(join.world, 'AP', 'f1', 'frequency', 'send', { position: 'LC', mode: 'CONTACT' }), ctx);
  const gr = step(fc.world, answer('LC', onlyOpen(fc.world).id), ctx);
  const ci = step(gr.world, entry(gr.world, 'LC', 'f1', 'frequency', 'confirm'), ctx);
  factIs(ci.world, 'f1', 'control', 'HELD', { holder: 'LC' });
  const split = step(ci.world, relEntry(ci.world, 'LC', 'f1', 'formation', 'split', { members: ['f2'] }, formation.id), ctx);
  // f2's life is still the join's ENDED (the split made a new record), the formation is not: nothing is restored
  assert.deepStrictEqual(split.world.flights.f2.life, join.world.flights.f2.life);
  const got = undoRefused(split.world, join.item, 'AP', ctx, 'UNDO_SUPERSEDED');
  assert.match(got.detail, new RegExp(formation.id));
});

test('undo of a join reopens the member and removes the relation (DES §11)', () => {
  const ctx = engineCtx();
  const w0 = engineWorld({ f1: { control: ['HELD', { holder: 'AP' }] }, f2: { control: ['HELD', { holder: 'AP' }] } });
  const join = step(w0, relEntry(w0, 'AP', 'f1', 'formation', 'join', { members: ['f2'], type: 'STANDARD' }), ctx);
  const un = undoStep(join.world, join.item, 'AP', ctx);
  assert.deepStrictEqual(un.world, w0);
});

test('undo removes the requests and records the item made (a split, a point-out; DES §7)', () => {
  const ctx = engineCtx();
  const w0 = engineWorld({ f1: { control: ['HELD', { holder: 'AP' }] }, f2: { control: ['HELD', { holder: 'AP' }] } });
  const po = step(w0, relEntry(w0, 'AP', 'f1', 'pointOut', 'propose', { to: 'LC' }), ctx);
  assert.deepStrictEqual(undoStep(po.world, po.item, 'AP', ctx).world, w0);
  const join = step(w0, relEntry(w0, 'AP', 'f1', 'formation', 'join', { members: ['f2'], type: 'STANDARD' }), ctx);
  const [formation] = Object.values(join.world.relations);
  const split = step(join.world, relEntry(join.world, 'AP', 'f1', 'formation', 'split', { members: ['f2'] }, formation.id), ctx);
  assert.deepStrictEqual(undoStep(split.world, split.item, 'AP', ctx).world, join.world);
});

test('undo of an answer reopens the request and restores what the grant changed (DES §7)', () => {
  const ctx = engineCtx();
  const w0 = engineWorld({ f1: { control: ['HELD', { holder: 'GC' }] } });
  const fc = step(w0, entry(w0, 'GC', 'f1', 'frequency', 'send', { position: 'LC', mode: 'CONTACT' }), ctx);
  const gr = step(fc.world, answer('LC', onlyOpen(fc.world).id), ctx);
  undoRefused(gr.world, gr.item, 'GC', ctx, 'NOT_UNDOABLE');
  assert.deepStrictEqual(undoStep(gr.world, gr.item, 'LC', ctx).world, fc.world);
});
