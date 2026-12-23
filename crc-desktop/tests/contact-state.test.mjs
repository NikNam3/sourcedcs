/* The states of an ATC contact on this scope (docs/adr/0203): every state reached and left, and a click steps what is shown. */
import test from 'node:test';
import assert from 'node:assert/strict';
import './helpers/client-env.mjs';
import { _resetContactStatesForTest, CONTACT_STATES, clickState, contactState, noteOwnership } from '../app/public/js/contact-state.js';

const rel = (over = {}) => ({ associated: true, flightId: 'f1', mine: false, handoffIn: null, handoffOut: null, poIn: null, poOut: null, ...over });
const at = (over, now = 1000) => { const r = noteOwnership(rel(over), now); return [contactState(r, true, now), r]; };
const state = (over, now) => at(over, now)[0];
const click = (over, now) => clickState(...at(over, now));
const po = (s) => ({ poIn: { id: 'p1', state: s, request: { id: 'r1' } } });

test.beforeEach(_resetContactStatesForTest);

test('without a flight: by its code alone', () => {
  assert.equal(contactState(rel({ associated: false }), true, 0), 'CODE');
  assert.equal(contactState(rel({ associated: false }), false, 0), 'PRIMARY');
  assert.equal(clickState('CODE', rel({ associated: false })), 'NONE');
});

test('a flight through a controller\'s hands: offered, mine, sent, read, somebody else\'s, opened, closed', () => {
  assert.equal(state({ handoffIn: { id: 'r' } }), 'OFFERED');
  assert.equal(click({ handoffIn: { id: 'r' } }), 'ACCEPT_HANDOFF');
  assert.equal(state({ handoffIn: { id: 'r' } }), 'OFFERED', 'until the server says it is mine');
  assert.equal(state({ mine: true }), 'MINE');
  assert.equal(click({ mine: true }), 'NONE');
  const path = []; for (let i = 0; i < 5; i++) path.push(state({}), click({}));
  assert.deepEqual(path, ['SENT', 'HANDOFF_GREEN', 'SENT_READ', 'HANDOFF_PDB', 'OTHER', 'EXPAND', 'OPENED', 'COLLAPSE', 'OTHER', 'EXPAND']);
});

test('taken back, everything read of it is forgotten: sent again it is new, and it is not left open', () => {
  click({}); assert.equal(state({}), 'OPENED');
  state({ mine: true }); assert.equal(state({}), 'SENT');
  click({}); click({}); assert.equal(state({}), 'OTHER');
});

test('a point-out: taken, read, and over the flight being mine', () => {
  assert.equal(state(po('PROPOSED')), 'POINTED_OUT');
  assert.equal(state(po('APPROVED')), 'POINT_OUT_TAKEN');
  assert.equal(click(po('APPROVED')), 'POINT_OUT_GREEN');
  assert.equal(state({ ...po('APPROVED'), mine: true }), 'MINE');
  _resetContactStatesForTest();
  assert.equal(state(po('APPROVED')), 'OTHER', 'approved before this scope looked: old news');
});

test('a click steps the exchange that is shown, not one behind it', () => {
  state({ mine: true, ...po('PROPOSED') });
  assert.equal(state(po('APPROVED')), 'POINT_OUT_TAKEN', 'it left me and I took its point-out');
  assert.equal(click(po('APPROVED')), 'POINT_OUT_GREEN');
  assert.equal(state(po('APPROVED')), 'SENT', 'the handoff is still unread');
});

test('every state is drawn, and one that a click changes says how', () => {
  for (const [name, s] of Object.entries(CONTACT_STATES)) {
    assert.ok(['NONE', 'LDB', 'PDB', 'FDB'].includes(s.block) && s.colour, name);
    if (s.reads || s.opens !== undefined) assert.ok(s.click, name);
  }
});
