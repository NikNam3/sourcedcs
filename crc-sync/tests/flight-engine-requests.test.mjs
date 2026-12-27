// The flight engine and the requests (STATE-MODEL-PLAN-S1 Task 14; docs/wip/DES-STATE-MODEL.md §5.4, §5.5; questions.md
// Q12 a/b, Q26, Q29; carry.md M2; 4-3-4 b, 2-1-18): a typed entry that matches an open request is its answer, the
// stand-by with a delay re-bases its request, a relation whose request closes without a grant ends, step 8 voids a
// request whose fact moved, and recheck runs the triggers alone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineWorld, engineCtx, entry, relEntry, answer, step, refused, onlyOpen, refsOf, factIs, recheckStep } from './helpers/flight-engine-world.mjs';

const CLEARED = ['CLEARED', { asFiled: true }];

/** f1 cleared, taxiing, LC holding it, at a runway end whose release switch is REQUIRED (owner AP). */
function releaseRequired() {
  const ctx = engineCtx();
  const w0 = engineWorld({ switches: { 'LTAG/05': 'REQUIRED' }, f1: { control: ['HELD', { holder: 'LC' }], clearance: CLEARED,
    surface: ['TAXIING', { taxiRoute: ['A'], holdShort: [] }] } });
  // 4-3-4 b, effect row 12: holding short holds the release and asks AP, from the system
  const hs = step(w0, entry(w0, 'LC', 'f1', 'surface', 'holdShort', { runwayEnd: 'LTAG/05' }), ctx);
  factIs(hs.world, 'f1', 'clearance', 'HOLD_FOR_RELEASE', { runwayEnd: 'LTAG/05' });
  const rel = onlyOpen(hs.world);
  assert.deepStrictEqual([rel.from, rel.to, rel.fact, rel.transition.kind, rel.basedOnVersion], ['system', 'AP', 'clearance', 'released', 1]);
  return { ctx, world: hs.world, rel };
}

test('Q12 a: a typed release is the grant of the release request, even while LC offers the flight to AP (Q26, 4-3-4)', () => {
  const { ctx, world, rel } = releaseRequired();
  const fc = step(world, entry(world, 'LC', 'f1', 'frequency', 'send', { position: 'AP', mode: 'CONTACT' }), ctx);
  const offer = Object.values(fc.world.requests).find(r => r.fact === 'control');
  assert.equal(offer.to, 'AP');
  // any other entry by AP is refused until it accepts (H205)
  refused(fc.world, entry(fc.world, 'AP', 'f1', 'vertical', 'maintain', { alt: 50 }), ctx, 'OFFERED_ACCEPT_FIRST');
  const typed = step(fc.world, entry(fc.world, 'AP', 'f1', 'clearance', 'released', { voidAt: 600000 }), ctx);
  assert.equal(typed.world.requests[rel.id].state, 'GRANTED');
  factIs(typed.world, 'f1', 'clearance', 'RELEASED', { voidAt: 600000 });
  assert.equal(typed.world.requests[offer.id].state, 'OPEN', 'the handoff offer stays');
  assert.deepStrictEqual(typed.item.cause, { subjectId: 'f1', answer: 'grant', request: rel.id, fact: 'clearance', kind: 'released' });
  assert.equal(typed.item.hat, 'AP');
});

test('Q12 b: HOLD n stands by, holds the release and keeps the request open (re-based before step 8; 4-3-4 b, 2-1-18)', () => {
  const { ctx, world, rel } = releaseRequired();
  const sb = step(world, answer('AP', rel.id, 'standBy', { expectedDelay: 10 }), ctx);
  factIs(sb.world, 'f1', 'clearance', 'HOLD_FOR_RELEASE', { expectedDelay: 10 });
  const after = sb.world.requests[rel.id];
  assert.equal(after.state, 'STANDING_BY');
  assert.equal(after.basedOnVersion, sb.world.flights.f1.facts.clearance.version);
  const gr = step(sb.world, answer('AP', rel.id), ctx);
  factIs(gr.world, 'f1', 'clearance', 'RELEASED');
  assert.equal(gr.world.requests[rel.id].state, 'GRANTED');
});

test('Q12 b typed: the release owner\'s HOLD n is the stand-by of the release request, not a plain entry that voids it (4-3-4 b 2; walk departure-release-required)', () => {
  const { ctx, world, rel } = releaseRequired();
  const typed = step(world, entry(world, 'AP', 'f1', 'clearance', 'holdRelease', { expectedDelay: 5 }), ctx);
  factIs(typed.world, 'f1', 'clearance', 'HOLD_FOR_RELEASE', { expectedDelay: 5 });
  const after = typed.world.requests[rel.id];
  assert.deepStrictEqual([after.state, after.basedOnVersion], ['STANDING_BY', typed.world.flights.f1.facts.clearance.version]);
  assert.deepStrictEqual(typed.item.cause, { subjectId: 'f1', answer: 'standBy', request: rel.id, fact: 'clearance', kind: 'released' });
  // the request kept its button: the owner's later grant releases
  const gr = step(typed.world, answer('AP', rel.id), ctx);
  factIs(gr.world, 'f1', 'clearance', 'RELEASED');
});

test('M2: a point-out the receiver refuses ends in the same item; granted, it is approved (5-4-7, DES §5.4)', () => {
  const ctx = engineCtx();
  const w0 = engineWorld({ f1: { control: ['HELD', { holder: 'AP' }] } });
  const po = step(w0, relEntry(w0, 'AP', 'f1', 'pointOut', 'propose', { to: 'LC' }), ctx);
  const [rel] = Object.values(po.world.relations);
  const req = onlyOpen(po.world);
  assert.deepStrictEqual([rel.state, req.from, req.to, req.relation, req.transition.kind, req.basedOnVersion],
    ['PROPOSED', 'AP', 'LC', { kind: 'pointOut', id: rel.id }, 'approve', 0]);
  assert.deepStrictEqual(refsOf(po.item).sort(), [`relation ${rel.id}`, `request ${req.id}`]);
  assert.deepStrictEqual(po.item.cause, { subjectId: 'f1', relation: 'pointOut', kind: 'propose' });

  const un = step(po.world, answer('LC', req.id, 'unable'), ctx);
  assert.equal(un.world.requests[req.id].state, 'REFUSED');
  assert.equal(un.world.relations[rel.id].state, 'ENDED');
  assert.equal(un.world.relations[rel.id].values.reason, 'notApproved');
  assert.deepStrictEqual(refsOf(un.item).sort(), [`relation ${rel.id}`, `request ${req.id}`]);

  const wd = step(po.world, answer('AP', req.id, 'withdraw'), ctx);
  assert.equal(wd.world.relations[rel.id].values.reason, 'notApproved');

  const gr = step(po.world, answer('LC', req.id, 'grantWithRestrictions', { restrictions: 'AT OR BELOW 080' }), ctx);
  assert.equal(gr.world.relations[rel.id].state, 'APPROVED');
  assert.equal(gr.world.relations[rel.id].values.restrictions, 'AT OR BELOW 080');
});

test('step 8: an open request whose fact moved this item turns VOID (DES §5.4)', () => {
  const { ctx, world, rel } = releaseRequired();
  // the clearance is amended while its release is requested: the request was based on the old clearance
  const lim = step(world, entry(world, 'LC', 'f1', 'clearance', 'limit', { limit: 'TARSU' }), ctx);
  assert.equal(lim.world.requests[rel.id].state, 'VOID');
  assert.ok(refsOf(lim.item).includes(`request ${rel.id}`));
  refused(lim.world, answer('AP', rel.id), ctx, 'REQUEST_CLOSED');
});

test('M17: one control offer at a time: FC LC then FC PAR, or HO PAR, withdraws the offer to LC (5-4-5, H205)', () => {
  const ctx = engineCtx();
  const w0 = engineWorld({ f1: { control: ['HELD', { holder: 'AP' }], surface: ['AIRBORNE'] } });
  const fc = step(w0, entry(w0, 'AP', 'f1', 'frequency', 'send', { position: 'LC', mode: 'CONTACT' }), ctx);
  const first = onlyOpen(fc.world);
  for (const second of [
    entry(fc.world, 'AP', 'f1', 'frequency', 'send', { position: 'PAR', mode: 'CONTACT' }),
    entry(fc.world, 'AP', 'f1', 'control', 'offer', { to: 'PAR' }),
  ]) {
    const got = step(fc.world, second, ctx);
    assert.equal(got.world.requests[first.id].state, 'WITHDRAWN');
    const open = onlyOpen(got.world);
    assert.equal(open.to, 'PAR');
    assert.equal(open.basedOnVersion, got.world.flights.f1.facts.control.version);
    assert.ok(refsOf(got.item).includes(`request ${first.id}`), 'the withdrawal is in the same item');
    refused(got.world, answer('LC', first.id), ctx, 'REQUEST_CLOSED');
  }
  // a release request on the same flight is not a control offer and stays
  const { ctx: c2, world: w2, rel } = releaseRequired();
  const ho = step(w2, entry(w2, 'LC', 'f1', 'frequency', 'send', { position: 'AP', mode: 'CONTACT' }), c2);
  assert.equal(ho.world.requests[rel.id].state, 'OPEN');
});

test('step 8: an open request on a flight whose record ended this item turns VOID (DES §5.1 life, §11)', () => {
  const ctx = engineCtx();
  const w0 = engineWorld({ f1: { control: ['HELD', { holder: 'AP' }] }, f2: { control: ['HELD', { holder: 'AP' }], surface: ['AIRBORNE'] } });
  const fc = step(w0, entry(w0, 'AP', 'f2', 'frequency', 'send', { position: 'LC', mode: 'CONTACT' }), ctx);
  const offer = onlyOpen(fc.world);
  const join = step(fc.world, relEntry(fc.world, 'AP', 'f1', 'formation', 'join', { members: ['f2'], type: 'STANDARD' }), ctx);
  assert.equal(join.world.requests[offer.id].state, 'VOID');
});

test('recheck: steps 7-9 alone move control when its trigger is met, one world item; nothing to do is null (Q29, H199)', () => {
  const agreed = ['TRANSFER_AGREED', { holder: 'AP', receiving: { position: 'LC' }, route: null, trigger: { atTime: 5000 } }, 2];
  const w0 = engineWorld({ f1: { control: agreed } });
  assert.equal(recheckStep(w0, ['f1'], engineCtx({}, 4000)), null);
  const got = recheckStep(w0, ['f1'], engineCtx({}, 6000));
  factIs(got.world, 'f1', 'control', 'HELD', { holder: 'LC' });
  assert.deepStrictEqual([got.item.source, got.item.hat, got.item.cause, got.item.at], ['world', null, { kind: 'trigger' }, 6000]);
  assert.deepStrictEqual(refsOf(got.item), ['fact f1 control']);
  assert.equal(recheckStep(engineWorld({ ended: ['f1'], f1: { control: agreed } }), ['f1'], engineCtx({}, 6000)), null);
});

test('Q12 a: two open requests the same entry would answer is CHOOSE with the request ids (DES §2 no first match)', () => {
  const ctx = engineCtx();
  const req = (id) => ({ id, subjectId: 'f1', fact: 'clearance', transition: { kind: 'released', args: {} }, from: 'system',
    to: 'AP', restrictions: null, state: 'OPEN', basedOnVersion: 1 });
  const w0 = engineWorld({ f1: { clearance: ['HOLD_FOR_RELEASE', { asFiled: true, runwayEnd: 'LTAG/05' }, 1] },
    requests: [req('r2'), req('r10')] });
  const got = refused(w0, entry(w0, 'AP', 'f1', 'clearance', 'released'), ctx, 'CHOOSE');
  assert.deepStrictEqual(got.candidates, ['r2', 'r10']);
});

test('HO LC, then LC before the accept: offered anew with the frequency, as it was offered (H205, H214); then no second time', () => {
  const ctx = engineCtx();
  const w0 = engineWorld({ f1: { control: ['HELD', { holder: 'AP' }], surface: ['AIRBORNE'] } });
  const contact = (w) => entry(w, 'AP', 'f1', 'frequency', 'send', { position: 'LC', mode: 'CONTACT' });
  const ho = step(w0, entry(w0, 'AP', 'f1', 'control', 'offer', { to: 'LC', trigger: { atFix: 'KEMER' }, released: false }), ctx);
  const first = onlyOpen(ho.world);
  const got = step(ho.world, contact(ho.world), ctx);
  const open = onlyOpen(got.world);
  assert.equal(got.world.requests[first.id].state, 'WITHDRAWN');
  const { frequency, trigger, released } = open.transition.args;
  assert.deepEqual([open.to, frequency, trigger, released], ['LC', { mode: 'CONTACT', at: null }, { atFix: 'KEMER' }, false]);
  const accepted = step(got.world, answer('LC', open.id), ctx);
  assert.equal(accepted.world.flights.f1.facts.frequency.values.position, 'LC');
  refused(got.world, contact(got.world), ctx, 'BAD_TRANSITION');
});
