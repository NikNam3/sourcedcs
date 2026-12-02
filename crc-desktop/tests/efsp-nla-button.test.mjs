// One NLA press for every NLA button (ADR 0172 §3, §7.9): bay/nla-button.js's pressNlaButton. Several receivers
// (`strip.nla.transferChoices`) open the receiver pick and send nothing; otherwise InvokeNla goes at once. Either way the
// button goes dead on a send: a direct one, or the pick's (a slow ack must not let a second InvokeNla through). The
// MARSHAL board's row button presses the same way (marshal-panel.js's _advance).
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { freshGraph } from './helpers/fresh-graph.mjs';
import { makeElement, descendants } from './helpers/dom-stub.js';
import { shippedTopology } from './helpers/topology-fixture.mjs';

const CHOICES = { toState: 'COMMENCED', transferTo: null, transferChoices: ['CV_APP1', 'CV_APP2'] };
const strip = (nla) => ({ stripId: 's1', rev: 3, stripType: 'CV_RECOVERY', state: 'STACK', ownerPositionId: 'CV_MARSHAL', facilityId: 'CARRIER', bayId: 'b', nla });
const fire = (el, type) => { for (const fn of el._listeners[type] || []) fn({ preventDefault() {}, stopPropagation() {}, target: { closest: () => null } }); };

async function load() {
  globalThis.document.body = makeElement('body');
  const g = freshGraph();
  (await g.import('panels/efsp/facility-topology.js')).setFacilityTopology(shippedTopology());
  const state = await g.import('panels/efsp/efsp-state.js');
  const ws = await g.import('panels/efsp/efsp-ws.js');
  const sent = [];
  ws.setEfspSender('_sendEfsp', () => {});
  ws.sendEfspSetPositions('CARRIER', ['CV_MARSHAL']);
  ws.setEfspSender('sendEfspMutation', (actingPositionId, s, op) => { sent.push({ actingPositionId, stripId: s.stripId, op }); return 'mid'; });
  const button = await g.import('panels/efsp/bay/nla-button.js');
  const marshal = await g.import('panels/efsp/marshal-panel.js');
  const pick = () => descendants(globalThis.document.body).find(n => n.dataset && n.dataset.testid === 'nla-receiver-pick') || null;
  return { state, button, marshal, sent, pick };
}

/** Chooses `positionId` in the open pick and presses its send button. */
function sendFromPick(popover, positionId) {
  const select = descendants(popover).find(n => n.dataset && n.dataset.testid === 'nla-receiver');
  select.value = positionId;
  fire(select, 'change');
  const send = descendants(popover).find(n => /efsp-coordinate-send-btn/.test(n.className));
  assert.equal(send.disabled, false);
  fire(send, 'click');
}

test('pressNlaButton: no choices sends InvokeNla at once and the button goes dead; a refused send leaves it live', async () => {
  const { button } = await load();
  const btn = makeElement('button');
  const ops = [];
  assert.equal(button.pressNlaButton(strip({ toState: 'COMMENCED' }), btn, { send: (op) => { ops.push(op); return true; } }), true);
  assert.deepEqual(ops, [{ kind: 'InvokeNla' }]);
  assert.equal(btn.disabled, true);
  const other = makeElement('button');
  assert.equal(button.pressNlaButton(strip({ toState: 'COMMENCED' }), other, { send: () => false }), false);
  assert.equal(other.disabled, false);
});

test('pressNlaButton: choices open the pick and send nothing; the button goes dead only when the pick sends', async () => {
  const { button } = await load();
  const btn = makeElement('button');
  let opened = null;
  const send = () => assert.fail('nothing is sent on a pick');
  button.pressNlaButton(strip(CHOICES), btn, { send, openPick: (s, anchor, choices, opts) => { opened = { s, anchor, choices, opts }; } });
  assert.deepEqual(opened.choices, ['CV_APP1', 'CV_APP2']);
  assert.equal(opened.anchor, btn);
  assert.equal(btn.disabled, false, 'opening the pick is not a send');
  opened.opts.onSent();
  assert.equal(btn.disabled, true);
});

test('the real pick: a send from it goes out with toPositionId and leaves the NLA button dead, as a direct send does (§7.9)', async () => {
  const { state, button, sent, pick } = await load();
  const s = strip(CHOICES);
  state.applyEfspSnapshot({ strips: [s], flightDataList: [], positions: [], bays: [], airspaces: [], correlations: [], marsa: [] });
  const btn = makeElement('button');
  button.pressNlaButton(s, btn);
  assert.equal(sent.length, 0);
  assert.ok(pick(), 'the receiver pick is open');
  sendFromPick(pick(), 'CV_APP2');
  assert.deepEqual(sent.map(m => m.op), [{ kind: 'InvokeNla', toPositionId: 'CV_APP2' }]);
  assert.equal(btn.disabled, true);
});

test('MARSHAL board: the row button presses through the NLA model, so several receivers are a pick, never a bare InvokeNla', async () => {
  const { state, marshal, sent, pick } = await load();
  const s = strip(CHOICES);
  state.applyEfspSnapshot({ strips: [s], flightDataList: [], positions: [], bays: [], airspaces: [], correlations: [], marsa: [] });
  const btn = makeElement('button');
  marshal._advance({ stripId: 's1' }, btn);
  assert.equal(sent.length, 0, 'no InvokeNla without a receiver');
  assert.ok(pick(), 'the receiver pick is open, anchored on the row button');
  sendFromPick(pick(), 'CV_APP1');
  assert.deepEqual(sent.map(m => m.op), [{ kind: 'InvokeNla', toPositionId: 'CV_APP1' }]);
  assert.equal(btn.disabled, true);
});

test('MARSHAL board: one receiver sends at once and the button goes dead; a button beside it sends its own op', async () => {
  const { state, marshal, sent } = await load();
  const s = strip({ toState: 'COMMENCED', transferTo: 'CV_APP1' });
  state.applyEfspSnapshot({ strips: [s], flightDataList: [], positions: [], bays: [], airspaces: [], correlations: [], marsa: [] });
  const btn = makeElement('button');
  marshal._advance({ stripId: 's1' }, btn);
  assert.deepEqual(sent.map(m => [m.actingPositionId, m.op]), [['CV_MARSHAL', { kind: 'InvokeNla' }]]);
  assert.equal(btn.disabled, true);
  const also = makeElement('button');
  marshal._advance({ stripId: 's1' }, also, { kind: 'Bolter' });
  assert.deepEqual(sent.at(-1).op, { kind: 'Bolter' });
});
