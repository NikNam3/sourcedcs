/* The controller's relation to a contact, from its flight's record, requests and relations (STATE-MODEL-PLAN-S3 Task 11;
   crc-sync docs/adr/0088). atc-scope.test.mjs has what each relation looks like on the scope. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { atcRelation } from '../app/public/js/atc-relation.js';

const letterOf = (p) => ({ LC: 'T', AP: 'A', CTR: 'C' })[p] ?? null;
const held = (holder, receiving = null) => ({ id: 'f1', facts: { control: { state: receiving ? 'TRANSFER_AGREED' : 'HELD', values: { holder, receiving } } } });
const offer = (from, to) => ({ id: 'r1', subjectId: 'f1', fact: 'control', from, to, state: 'OPEN' });
const askPo = (from, to, state = 'OPEN', n = 1) => ({ id: `r${n + 1}`, subjectId: 'f1', relation: { kind: 'pointOut', id: `rel${n}` }, from, to, state });
const po = (from, to, state, n = 1) => ({ id: `rel${n}`, kind: 'pointOut', state, parties: [{ role: 'flight', flightId: 'f1' }, { role: 'transferring', positionId: from }, { role: 'receiver', positionId: to }] });
const rel = (record, around, ...hats) => atcRelation(record, around, new Set(hats), letterOf);

test('no record this session sees: not associated, whatever name the contact has', () => {
  assert.deepEqual(rel(null, {}, 'AP'), { associated: false, flightId: null, owner: null, ownerLetter: null, mine: false, place: null,
    handoffIn: null, handoffOut: null, poIn: null, poOut: null });
});

test('held by me, by another, by nobody, by one without a letter', () => {
  const of = (record) => { const r = rel(record, {}, 'AP'); return [r.associated, r.owner, r.ownerLetter, r.mine]; };
  assert.deepEqual(of(held('AP')), [true, 'AP', 'A', true]);
  assert.deepEqual(of(held('CTR')), [true, 'CTR', 'C', false]);
  assert.deepEqual(of(held(null)), [true, null, null, false]);
  assert.deepEqual(of(held('XX')), [true, 'XX', null, false], 'never a letter made up');
});

test('an offer is in or out by whose it is; inside my own Positions it is in', () => {
  const requests = [offer('CTR', 'AP')];
  assert.equal(rel(held('CTR'), { requests }, 'AP').handoffIn, requests[0]);
  assert.deepEqual(rel(held('CTR'), { requests }, 'CTR').handoffOut, { recipientLetter: 'A' });
  const third = rel(held('CTR'), { requests }, 'LC');
  assert.deepEqual([third.handoffIn, third.handoffOut], [null, null]);
  const both = rel(held('CTR'), { requests }, 'CTR', 'AP');
  assert.deepEqual([both.handoffIn, both.handoffOut], [requests[0], null]);
});

test('an offer to a Position worked on another map is not shown on this one', () => {
  const on = (places) => atcRelation(held('CTR'), { requests: [offer('CTR', 'AP')] }, new Set(['CTR', 'AP']), letterOf, (p) => places[p]);
  const seen = (r) => [!!r.handoffIn, r.place];
  assert.deepEqual(seen(on({ CTR: 'ASIDE', AP: 'OWN' })), [true, 'ASIDE']);
  assert.deepEqual(seen(on({ CTR: 'OWN', AP: 'ASIDE' })), [false, 'OWN']);
  assert.deepEqual(seen(on({ CTR: 'OWN', AP: 'TAKEN' })), [true, 'OWN']);
});

test('an accepted handoff shows the receiver from the accept, also while control is still to move', () => {
  const r = rel(held('CTR', { position: 'AP' }), {}, 'CTR');
  assert.deepEqual([r.owner, r.mine], ['AP', false]);
  assert.equal(rel(held('CTR', { position: 'AP' }), {}, 'AP').mine, true);
  assert.equal(rel(held('AP', { outside: 'ANKARA' }), {}, 'AP').mine, true, 'an agency outside has no scope here: mine until it moves');
});

test('a point-out asked, approved and refused, at both ends', () => {
  const asked = { requests: [askPo('LC', 'AP')], relations: [po('LC', 'AP', 'PROPOSED')] };
  assert.deepEqual(rel(held('LC'), asked, 'AP').poIn, { id: 'rel1', state: 'PROPOSED', request: asked.requests[0] });
  assert.deepEqual(rel(held('LC'), asked, 'LC').poOut, { id: 'rel1', state: 'PROPOSED', recipientLetter: 'A' });
  const approved = { relations: [po('LC', 'AP', 'APPROVED')] };
  assert.deepEqual(rel(held('LC'), approved, 'AP').poIn, { id: 'rel1', state: 'APPROVED', request: null });
  assert.deepEqual(rel(held('LC'), approved, 'LC').poOut, { id: 'rel1', state: 'APPROVED', recipientLetter: 'A' });
  const refused = { requests: [askPo('LC', 'AP', 'REFUSED')] };
  assert.deepEqual(rel(held('LC'), refused, 'LC').poOut, { id: 'rel1', state: 'REFUSED', recipientLetter: 'A' });
  assert.equal(rel(held('LC'), refused, 'AP').poIn, null);
});

test('of two point-outs the one still waiting is shown', () => {
  const around = { requests: [askPo('LC', 'CTR', 'OPEN', 2)], relations: [po('LC', 'AP', 'APPROVED', 1), po('LC', 'CTR', 'PROPOSED', 2)] };
  assert.deepEqual(rel(held('LC'), around, 'LC').poOut, { id: 'rel2', state: 'PROPOSED', recipientLetter: 'C' });
});
