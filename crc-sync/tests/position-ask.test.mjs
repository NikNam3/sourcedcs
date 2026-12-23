// Sectors that hang together, and asking for a held Position (docs/superpowers/specs/2026-12-23-ankara-sectors-design.md §6, §7),
// over the real runtime's Facilities: three sectors in a row, A touches B touches C.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { centersKit, flyingKit } from './helpers/centers-kit.mjs';
const require = createRequire(import.meta.url);
const { setPositions, signOff } = require('../src/positions/positions-wire.js');
const { createPositionAsks } = require('../src/positions/position-ask.js');
const { createPositionAskWire } = require('../src/positions/position-ask-wire.js');

const [A, B, C] = ['SEC_A', 'SEC_B', 'SEC_C'];
const F = 'C_ACC';

/** The wire over `k`'s Positions; `as(who)` is one controller's session. */
function wired(k = centersKit({ sectors: true })) {
  const given = [];
  const positionStoreFor = (f) => k.positionStores.get(f) ?? null;
  const asks = createPositionAsks({ directory: k.directory, positionStoreFor });
  const ctx = { directory: k.directory, positionStoreFor, asks, onStaffingChanged: () => asks.prune() };
  const wire = createPositionAskWire({ directory: k.directory, positionStoreFor, asks, wallClock: k.wallClock, onAsks: () => {},
    onGiven: (ids) => { given.push(ids); ctx.onStaffingChanged(); } });
  let n = 0;
  const as = (who) => {
    const session = { controllerId: who, who };
    const send = (type, more) => wire.handle(session, { type, clientMutationId: `${who}-${n++}`, ...more });
    return {
      set: (positions, facilityId = F) => setPositions(ctx, session, { facilityId, signedOn: positions }).ack,
      draft: (positions, facilityId = F, more = {}) => send('efsp-position-draft', { facilityId, positions, ...more }),
      ask: (positions, facilityId = F) => send('efsp-position-ask', { facilityId, positions }),
      answer: (askId, answer, more = {}) => send('efsp-position-answer', { askId, answer, ...more }),
      asks: () => asks.of(who),
      leave: () => signOff(ctx, who),
      at: (facilityId = F) => positionStoreFor(facilityId).signedOnBy(who),
    };
  };
  const primary = (p) => positionStoreFor(k.directory.facilityOf(p)).primaryOf(p);
  return { k, as, given, primary, wire };
}

test('Positions that do not hang together are refused, and nothing changes', () => {
  const { as, primary } = wired();
  const ann = as('ann');
  assert.equal(ann.set([A, B]).ok, true);
  const ack = ann.set([A, C]);
  assert.deepEqual([ack.ok, ack.refusal.code], [false, 'NOT_ADJACENT']);
  assert.deepEqual(ack.signedOn, [A, B], 'the answer says what is still held');
  assert.deepEqual([primary(A), primary(B), primary(C)], ['ann', 'ann', null]);
  assert.equal(ann.set([A, B, C]).ok, true);
  assert.equal(as('bob').set(['CTR_WEST'], 'C_WEST').ok, true, 'a Facility without the rule has none');
});

test('declared again after a lost connection, though somebody took the middle sector: Observer there, Primary at the others', () => {
  const { as, primary } = wired();
  const ann = as('ann');
  ann.set([A, B, C]);
  ann.leave();
  as('bob').set([B]);
  assert.equal(ann.set([A, B, C]).ok, true);
  assert.deepEqual([primary(A), primary(B), primary(C)], ['ann', 'bob', 'ann']);
});

test('two controllers take the same free sector at once: one Primary, one Observer, neither loses another', () => {
  const { as, primary } = wired();
  as('ann').set([A]);
  as('bob').set([C]);
  as('ann').set([A, B]);
  as('bob').set([B, C]);
  assert.deepEqual([primary(A), primary(B), primary(C)], ['ann', 'ann', 'bob']);
  assert.deepEqual(as('bob').at(), [B, C]);
});

test('a draft says what may be added and left out, and applies nothing', async () => {
  const { as, primary } = wired();
  const ann = as('ann');
  const of = async (...positions) => { const { ok, addable, droppable } = await ann.draft(positions); return [ok, addable, droppable]; };
  assert.deepEqual(await of(), [true, [A, B, C], []]);
  assert.deepEqual(await of(A), [true, [B], [A]]);
  assert.deepEqual(await of(B), [true, [A, C], [B]]);
  assert.deepEqual(await of(A, B, C), [true, [], [A, C]]);
  const not = await ann.draft([A, C]);
  assert.deepEqual([not.ok, not.refusal.code], [false, 'NOT_ADJACENT']);
  assert.equal(primary(A), null);
  const kept = await ann.draft([A, C, B], F, { trim: true });
  assert.deepEqual(kept.positions, [A, C, B]);
  const largest = await ann.draft([A, C], F, { trim: true });
  assert.deepEqual([largest.ok, largest.positions, largest.addable], [true, [A], [B]], 'trimmed to the largest part that hangs together');
  assert.equal((await ann.draft([A], 'NOPE')).refusal.code, 'VALIDATION_ERROR');
});

test('a middle sector is asked for: the part that would be cut off goes along, and the flights with it', async () => {
  const k = flyingKit({ sectors: true });
  const { as, primary, given } = wired(k);
  const [ann, bob] = [as('ann'), as('bob')];
  ann.set([A, B, C]);
  const id = k.fly({ pos: B, route: ['SECCC'], at: { lat: 27, lon: 32 } });
  assert.equal((await bob.ask([B])).ok, true);
  const [ask] = ann.asks();
  assert.deepEqual({ ...ask, id: null }, { id: null, facilityId: F, from: 'bob', to: 'ann', positions: [B], along: [C] });
  assert.deepEqual(bob.asks(), ann.asks());
  assert.equal((await ann.answer(ask.id, 'GIVE')).ok, true);
  assert.deepEqual([primary(A), primary(B), primary(C)], ['ann', 'bob', 'bob']);
  assert.deepEqual([ann.at(), bob.at()], [[A], [B, C]]);
  assert.deepEqual(given, [['ann', 'bob']]);
  assert.deepEqual([ann.asks(), bob.asks()], [[], []]);
  assert.equal(k.record(id).facts.control.values.holder, B);
  assert.deepEqual(k.flight.staffing.hatsOf('bob').filter(p => [A, B, C].includes(p)), [B, C]);
});

test('an open handoff into a given sector stays open, and the new holder accepts it', async () => {
  const k = flyingKit({ sectors: true });
  const { as } = wired(k);
  const [ann, bob] = [as('ann'), as('bob')];
  as('cem').set([A]);
  ann.set([B]);
  const id = k.fly({ pos: A, route: ['SECBB', 'SECCC'], at: { lat: 27, lon: 29.9 } });
  k.run(1);
  assert.equal(k.type(A, id, `HO ${B}`).ok, true);
  const offer = k.offer(id);
  await bob.ask([B]);
  await ann.answer(ann.asks()[0].id, 'GIVE');
  k.run(3);
  assert.equal(k.offer(id).id, offer.id);
  assert.deepEqual(k.flight.staffing.hatsOf('bob').filter(p => p === B), [B]);
  assert.equal(k.answer(B, offer.id, 'grant').ok, true);
  assert.equal(k.record(id).facts.control.values.receiving.position, B);
});

test('KEEP ends an ask; so does the asker leaving, the holder signing off, and no Position asked for', async () => {
  const { as, primary } = wired();
  const [ann, bob] = [as('ann'), as('bob')];
  ann.set([A, B]);
  bob.set([C]);
  await bob.ask([B]);
  assert.equal((await ann.answer(ann.asks()[0].id, 'KEEP')).ok, true);
  assert.deepEqual([ann.asks(), primary(B)], [[], 'ann']);
  await bob.ask([B]);
  bob.leave();
  assert.deepEqual(ann.asks(), []);
  await bob.ask([B]);
  ann.set([A]);
  assert.deepEqual(bob.asks(), []);
  ann.set([A, B]);
  await bob.ask([B]);
  await bob.ask([]);
  assert.deepEqual(ann.asks(), []);
});

test('an asker with nothing signed on who leaves is gone too; asking again replaces the ask', async () => {
  const { as } = wired();
  const [ann, bob] = [as('ann'), as('bob')];
  ann.set([A, B, C]);
  await bob.ask([A]);
  await bob.ask([C]);
  assert.deepEqual(ann.asks().map(a => a.positions), [[C]]);
  bob.leave();
  assert.deepEqual(ann.asks(), []);
});

test('one ask for each holder; a sector that would hang alone is not given', async () => {
  const { as, primary } = wired();
  const [ann, bob, cem] = [as('ann'), as('bob'), as('cem')];
  ann.set([B]);
  bob.set([C]);
  cem.set([A]);
  await cem.ask([B, C]);
  assert.deepEqual([ann.asks().map(a => a.positions), bob.asks().map(a => a.positions)], [[[B]], [[C]]]);
  assert.equal((await bob.answer(bob.asks()[0].id, 'GIVE')).refusal.code, 'NOT_ADJACENT');
  assert.equal((await ann.answer(ann.asks()[0].id, 'GIVE')).ok, true);
  assert.equal((await bob.answer(bob.asks()[0].id, 'GIVE')).ok, true);
  assert.deepEqual([primary(A), primary(B), primary(C)], ['cem', 'cem', 'cem']);
});

test('what cannot be asked for: a free one, one\'s own, one that would hang alone, one of another Facility', async () => {
  const { as } = wired();
  const [ann, bob] = [as('ann'), as('bob')];
  ann.set([B, C]);
  bob.set([A]);
  const code = async (...x) => (await bob.ask(...x)).refusal?.code;
  assert.equal(await code([A]), 'VALIDATION_ERROR');
  assert.equal(await code([C]), 'NOT_ADJACENT');
  assert.equal(await code(['CTR_WEST']), 'VALIDATION_ERROR');
  bob.set([]);
  assert.equal(await code([A]), 'VALIDATION_ERROR', 'free: sign on to it');
  assert.deepEqual(ann.asks(), []);
});

test('only the holder answers, GIVE or KEEP, an ask there is; a repeat is answered once', async () => {
  const { as, given } = wired();
  const [ann, bob] = [as('ann'), as('bob')];
  ann.set([A, B]);
  await bob.ask([B]);
  const { id } = ann.asks()[0];
  assert.equal((await bob.answer(id, 'GIVE')).refusal.code, 'NOT_HOLDING_POSITION');
  assert.equal((await ann.answer(id, 'YES')).refusal.code, 'VALIDATION_ERROR');
  assert.equal((await ann.answer('nope', 'GIVE')).refusal.code, 'NOT_FOUND');
  const first = await ann.answer(id, 'GIVE', { clientMutationId: 'same' });
  assert.deepEqual(await ann.answer(id, 'GIVE', { clientMutationId: 'same' }), first);
  assert.equal(first.ok, true);
  assert.equal(given.length, 1);
});

test('a Position of a Facility without the rule is asked for and given just the same', async () => {
  const { as, primary } = wired();
  const [ann, bob] = [as('ann'), as('bob')];
  ann.set(['CTR_WEST'], 'C_WEST');
  assert.equal((await bob.ask(['CTR_WEST'], 'C_WEST')).ok, true);
  assert.deepEqual(ann.asks()[0].along, []);
  await ann.answer(ann.asks()[0].id, 'GIVE');
  assert.equal(primary('CTR_WEST'), 'bob');
});
