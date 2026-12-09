// Undo (STATE-MODEL-PLAN-S1 Task 14; docs/wip/DES-STATE-MODEL.md §5.3, §7, §11; H95, H211): the inverse of a
// controller's own item with all its effects, all or nothing. Review Focus 5 (`undo is all or nothing`) is here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { deepFreeze } from './helpers/flight-kit.mjs';
import { engineWorld, engineCtx, entry, relEntry, event, answer, step, refused, undoStep, onlyOpen, factIs, contentOf } from './helpers/flight-engine-world.mjs';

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
  assert.deepStrictEqual(contentOf(un.world), contentOf(w0));
  // M16: versions only grow (lateral 2 -> 4 by the heading and its cancelSid, 5 by the undo; vertical 1 -> 2 -> 3)
  assert.deepStrictEqual([un.world.flights.f1.facts.lateral.version, un.world.flights.f1.facts.vertical.version], [5, 3]);
  assert.deepStrictEqual([un.item.source, un.item.hat, un.item.cause, un.item.at], ['controller', 'AP', { undo: fh.item.id }, 1000]);
  assert.notEqual(un.item.id, fh.item.id);
  for (const c of un.item.changes) {
    const done = fh.item.changes.find(d => JSON.stringify(d.ref) === JSON.stringify(c.ref));
    assert.deepStrictEqual(c.from, done.to);
    assert.deepStrictEqual({ ...c.to, version: 0 }, { ...done.from, version: 0 });
    assert.deepStrictEqual(c.to, un.world.flights.f1.facts[c.ref.fact]);
  }
});

test('M16: versions only grow, so an entry based on the undone version is STALE_FACT (DES §5.1, H95)', () => {
  const ctx = engineCtx();
  const w0 = onSid();
  const fh = step(w0, entry(w0, 'AP', 'f1', 'lateral', 'heading', { heading: 90 }), ctx);
  const typedOnVector = entry(fh.world, 'AP', 'f1', 'lateral', 'heading', { heading: 180 });
  const typedBefore = entry(w0, 'AP', 'f1', 'lateral', 'heading', { heading: 180 });
  const un = undoStep(fh.world, fh.item, 'AP', ctx);
  refused(un.world, typedOnVector, ctx, 'STALE_FACT');
  refused(un.world, typedBefore, ctx, 'STALE_FACT');
  // another entry after the undo makes version 6, never 4 or 5 again
  const alt = step(un.world, entry(un.world, 'AP', 'f1', 'lateral', 'direct', { fix: 'TARSU' }), ctx);
  assert.equal(alt.world.flights.f1.facts.lateral.version, 6);
  refused(alt.world, typedOnVector, ctx, 'STALE_FACT');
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
  assert.deepStrictEqual(un.world.flights.f2.life, { state: 'ACTIVE' });
});

test('undo removes the requests and records the item made (a split, a point-out; DES §7)', () => {
  const ctx = engineCtx();
  const w0 = engineWorld({ f1: { control: ['HELD', { holder: 'AP' }] }, f2: { control: ['HELD', { holder: 'AP' }] } });
  const po = step(w0, relEntry(w0, 'AP', 'f1', 'pointOut', 'propose', { to: 'LC' }), ctx);
  assert.deepStrictEqual(undoStep(po.world, po.item, 'AP', ctx).world, w0);
  const join = step(w0, relEntry(w0, 'AP', 'f1', 'formation', 'join', { members: ['f2'], type: 'STANDARD' }), ctx);
  const [formation] = Object.values(join.world.relations);
  const split = step(join.world, relEntry(join.world, 'AP', 'f1', 'formation', 'split', { members: ['f2'] }, formation.id), ctx);
  const un = undoStep(split.world, split.item, 'AP', ctx);
  assert.deepStrictEqual(contentOf(un.world), contentOf(join.world));
  assert.equal(un.world.relations[formation.id].version, 2, 'M16: JOINED again at a new version');
});

test('undo of an answer reopens the request and restores what the grant changed (DES §7)', () => {
  const ctx = engineCtx();
  const w0 = engineWorld({ f1: { control: ['HELD', { holder: 'GC' }] } });
  const fc = step(w0, entry(w0, 'GC', 'f1', 'frequency', 'send', { position: 'LC', mode: 'CONTACT' }), ctx);
  const gr = step(fc.world, answer('LC', onlyOpen(fc.world).id), ctx);
  undoRefused(gr.world, gr.item, 'GC', ctx, 'NOT_UNDOABLE');
  const un = undoStep(gr.world, gr.item, 'LC', ctx);
  assert.deepStrictEqual(contentOf(un.world), contentOf(fc.world));
  // the reopened offer is re-based on control's new version (M16), so it is not stale, and can be accepted again
  const req = onlyOpen(un.world);
  assert.equal(req.basedOnVersion, un.world.flights.f1.facts.control.version);
  assert.equal(req.basedOnVersion, 3);
  factIs(step(un.world, answer('LC', req.id), ctx).world, 'f1', 'control', 'HELD', { holder: 'LC' });
});

// Final review 3 #1: a later change the item's refs do not see supersedes the undo too (DES §5.1 life, §5.4; H95).
test('a later offer on a record the split made: undo of the split is UNDO_SUPERSEDED (DES §5.4)', () => {
  const ctx = engineCtx();
  const w0 = engineWorld({ f1: { control: ['HELD', { holder: 'AP' }], surface: ['AIRBORNE'] }, f2: { control: ['HELD', { holder: 'AP' }] } });
  const join = step(w0, relEntry(w0, 'AP', 'f1', 'formation', 'join', { members: ['f2'], type: 'STANDARD' }), ctx);
  const [formation] = Object.values(join.world.relations);
  const split = step(join.world, relEntry(join.world, 'AP', 'f1', 'formation', 'split', { members: ['f2'] }, formation.id), ctx);
  const made = split.item.changes.find(c => c.ref.type === 'record' && c.from === null).ref.subjectId;
  const fc = step(split.world, entry(split.world, 'AP', made, 'frequency', 'send', { position: 'LC', mode: 'CONTACT' }), ctx);
  assert.equal(onlyOpen(fc.world).subjectId, made);
  const got = undoRefused(fc.world, split.item, 'AP', ctx, 'UNDO_SUPERSEDED');
  assert.match(got.detail, /request .* names what the undo removes/);
});

test('a later offer opened on a picked-up control: undo of the pickup is UNDO_SUPERSEDED (DES §5.4, M16)', () => {
  const ctx = engineCtx();
  const w0 = engineWorld({ f1: { surface: ['AIRBORNE'] } });
  const pu = step(w0, entry(w0, 'AP', 'f1', 'control', 'take'), ctx);
  factIs(pu.world, 'f1', 'control', 'HELD', { holder: 'AP' });
  const fc = step(pu.world, entry(pu.world, 'AP', 'f1', 'frequency', 'send', { position: 'LC', mode: 'CONTACT' }), ctx);
  assert.equal(onlyOpen(fc.world).basedOnVersion, pu.world.flights.f1.facts.control.version);
  const got = undoRefused(fc.world, pu.item, 'AP', ctx, 'UNDO_SUPERSEDED');
  assert.match(got.detail, /open on what the item left/);
  // withdrawn, the offer no longer stands on it: the pickup undoes
  const wd = step(fc.world, answer('AP', onlyOpen(fc.world).id, 'withdraw'), ctx);
  factIs(undoStep(wd.world, pu.item, 'AP', ctx).world, 'f1', 'control', 'NONE');
});

test('a heading on a flight that joined since: undo is UNDO_SUPERSEDED, nothing written on the ended record (DES §5.1 life, H215)', () => {
  const ctx = engineCtx();
  const w0 = engineWorld({ f1: { control: ['HELD', { holder: 'AP' }], surface: ['AIRBORNE'] },
    f2: { control: ['HELD', { holder: 'AP' }], surface: ['AIRBORNE'] } });
  const fh = step(w0, entry(w0, 'AP', 'f2', 'lateral', 'heading', { heading: 90 }), ctx);
  const join = step(fh.world, relEntry(fh.world, 'AP', 'f1', 'formation', 'join', { members: ['f2'], type: 'STANDARD' }), ctx);
  assert.equal(join.world.flights.f2.life.state, 'ENDED');
  const got = undoRefused(join.world, fh.item, 'AP', ctx, 'UNDO_SUPERSEDED');
  assert.match(got.detail, /flight f2 ended since/);
});

test('undo that would bind a code another ACTIVE flight holds now is UNDO_SUPERSEDED: of an end, of a re-clear (ADR 0175 §7; Q35)', () => {
  const cleared = (code) => ['CLEARED', { asFiled: true, code, release: 'REL' }];
  const w0 = engineWorld({ f1: { control: ['HELD', { holder: 'CD' }], clearance: cleared('4567') } });
  // the probe-store path: f1 dropped (4567 is free), f2 cleared with 4567 since, CD undoes the drop
  const dropped = step(w0, { source: 'controller', hat: 'CD', sessionHats: ['CD'], end: { subjectId: 'f1', reason: 'DROPPED' } }, engineCtx());
  /** `w` with f2 cleared to 4567 since (world-reads.js codeHeldBy reads the world the undo is made in, R2 M6). */
  const f2Takes4567 = (w) => {
    const t = structuredClone(w);
    t.flights.f2.facts.clearance = { state: 'CLEARED', values: { ...t.flights.f2.facts.clearance.values, code: '4567' }, version: 1 };
    return t;
  };
  const got = undoRefused(f2Takes4567(dropped.world), dropped.item, 'CD', engineCtx(), 'UNDO_SUPERSEDED');
  assert.match(got.detail, /^CSF2 holds 4567 now/);
  assert.deepStrictEqual(undoStep(dropped.world, dropped.item, 'CD', engineCtx()).world.flights.f1.life, { state: 'ACTIVE' });
  // a re-clear from 4567 to 5123, then 4567 given to f2: the undo would hand f1 4567 back
  const ctx = engineCtx();
  const again = step(w0, entry(w0, 'CD', 'f1', 'clearance', 'clear', { asFiled: true, code: '5123', release: 'REL' }), ctx);
  const back = undoRefused(f2Takes4567(again.world), again.item, 'CD', ctx, 'UNDO_SUPERSEDED');
  assert.match(back.detail, /^CSF2 holds 4567 now/);
  // the flight's own code is not another's: a re-clear that kept the code undoes
  const ownCtx = engineCtx();
  const kept = step(w0, entry(w0, 'CD', 'f1', 'clearance', 'clear', { asFiled: true, code: '4567', release: 'HFR' }), ownCtx);
  factIs(undoStep(kept.world, kept.item, 'CD', ownCtx).world, 'f1', 'clearance', 'CLEARED', { code: '4567', release: 'REL' });
});

test('R3a I1 (a): undo of an item that sent a plan status to the SOT is UNDO_SUPERSEDED; the controller amends (local, DES §7)', () => {
  const filed = { control: ['HELD', { holder: 'CD' }], plan: ['FILED', { planRef: 'dd1801/17' }] };
  // the first IFR clearance activated plan 17 and the outbox sent `active`: the SOT has no way back to `submitted`
  const ctx = engineCtx();
  const w0 = engineWorld({ f1: filed });
  const clear = step(w0, entry(w0, 'CD', 'f1', 'clearance', 'clear', { asFiled: true, code: '4567', release: 'REL' }), ctx);
  factIs(clear.world, 'f1', 'plan', 'ACTIVE', { planRef: 'dd1801/17' });
  const got = undoRefused(clear.world, clear.item, 'CD', ctx, 'UNDO_SUPERSEDED');
  assert.equal(got.detail, 'plan dd1801/17 is active at the SOT');
  // a drop closed the plan: undo would reopen a record whose plan the SOT has closed
  const drop = step(clear.world, { source: 'controller', hat: 'CD', sessionHats: ['CD'], end: { subjectId: 'f1', reason: 'DROPPED' } }, ctx);
  factIs(drop.world, 'f1', 'plan', 'CLOSED', { planRef: 'dd1801/17' });
  assert.equal(undoRefused(drop.world, drop.item, 'CD', ctx, 'UNDO_SUPERSEDED').detail, 'plan dd1801/17 is closed at the SOT');
  // an item that moves no plan to a sent status still undoes: a drop of a FILED plan (it stays FILED), an ACTIVE plan
  // with no planRef (nothing was sent)
  const fctx = engineCtx();
  const wf = engineWorld({ f1: filed });
  const dropFiled = step(wf, { source: 'controller', hat: 'CD', sessionHats: ['CD'], end: { subjectId: 'f1', reason: 'DROPPED' } }, fctx);
  assert.deepStrictEqual(undoStep(dropFiled.world, dropFiled.item, 'CD', fctx).world.flights.f1.life, { state: 'ACTIVE' });
  const nctx = engineCtx();
  const wn = engineWorld({ f1: { control: ['HELD', { holder: 'CD' }] } });
  const noRef = step(wn, entry(wn, 'CD', 'f1', 'clearance', 'clear', { asFiled: true, code: '4567', release: 'REL' }), nctx);
  factIs(undoStep(noRef.world, noRef.item, 'CD', nctx).world, 'f1', 'plan', 'NONE', { planRef: null, arrivalAt: null });
});
