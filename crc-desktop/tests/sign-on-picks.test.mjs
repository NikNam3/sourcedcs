/* Picking and asking on the sign-on map (panels/sign-on/picks.js) against a server played by the test. */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { freshGraph } from './helpers/fresh-graph.mjs';
import { shippedTopology, shippedFacility } from './helpers/topology-fixture.mjs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createPositionAskWire } = require('../../crc-sync/src/positions/position-ask-wire.js');

const settled = () => new Promise(r => setTimeout(r, 5));
const { directory } = shippedFacility();
const draftWire = createPositionAskWire({ directory, asks: { ask: () => null }, wallClock: { now: () => 1 }, onAsks() {}, onGiven() {} });

/** The client's modules, a snapshot in them, and the server's own answers to a draft. `held` is `{ <Position>: name }`. */
async function client({ held = {}, last = null, coverage = [] } = {}) {
  localStorage.clear();
  if (last) localStorage.setItem('crc-desktop-last-positions', JSON.stringify(last));
  const g = freshGraph();
  const [sync, ws, state, registry, picture, picks] = await Promise.all(['sync.js', 'panels/efsp/efsp-ws.js', 'panels/efsp/efsp-state.js', 'panels/efsp/efsp-message-registry.js', 'picture.js', 'panels/sign-on/picks.js'].map(f => g.import(f)));
  await g.import('panels/efsp/efsp-messages.js');
  const sent = [];
  ws.setEfspSender('_sendEfsp', (msg) => {
    sent.push(msg);
    if (msg.type.startsWith('efsp-position-')) draftWire.handle({ controllerId: 'me', who: 'me' }, msg).then(registry.dispatchEfspMessage);
    return true;
  });
  const staff = (who) => directory.facilityIds().flatMap(f => directory.positionsOf(f).map(positionId => ({ positionId, facilityId: f, observers: [], frequencies: [],
    primary: who[positionId] ? { controllerId: who[positionId], controllerName: who[positionId] } : null })));
  picture.setCoverage([], coverage, false);
  registry.dispatchEfspMessage({ type: 'efsp-snapshot', facilityTopology: shippedTopology(), positionLetters: directory.positionLetters(), positions: staff(held), self: { controllerId: 'me' } });
  const staffed = (who) => directory.facilityIds().forEach(f => registry.dispatchEfspMessage({ type: 'efsp-positions', facilityId: f, positions: staff(who).filter(p => p.facilityId === f) }));
  const ack = (facilityId, signedOn) => registry.dispatchEfspMessage({ type: 'efsp-positions-ack', facilityId, signedOn, ok: true });
  return { picks, sent, staffed, ack, asks: (asks) => { registry.dispatchEfspMessage({ type: 'efsp-position-asks', asks }); picks.followAsks(); }, ws, sync };
}
const draftOf = (c, f = 'ANKARA') => c.picks.picked().draft[f] ?? [];
const declared = (c) => c.sent.filter(m => m.type === 'efsp-set-positions').map(m => [m.facilityId, m.signedOn]);

test('sectors that touch are taken, one that does not is not; nothing is declared before SIGN ON', async () => {
  const c = await client();
  c.picks.resetPicks();
  await settled();
  c.picks.pick('ANKARA', ['LTAA14L', 'LTAA14U']);
  await settled();
  c.picks.pick('ANKARA', ['LTAA15L', 'LTAA15U']);
  await settled();
  assert.deepEqual(draftOf(c), ['LTAA14L', 'LTAA14U', 'LTAA15L', 'LTAA15U']);
  c.picks.pick('ANKARA', ['LTAA1L']);
  await settled();
  assert.deepEqual(draftOf(c), ['LTAA14L', 'LTAA14U', 'LTAA15L', 'LTAA15U']);
  c.picks.pick('INCIRLIK', ['AP']);
  assert.deepEqual(declared(c), []);
  assert.deepEqual(c.picks.submitPicks(), ['LTAA14L', 'LTAA14U', 'LTAA15L', 'LTAA15U', 'AP']);
  assert.deepEqual(declared(c), [['ANKARA', ['LTAA14L', 'LTAA14U', 'LTAA15L', 'LTAA15U']], ['INCIRLIK', ['AP']]]);
});

test('two clicks before the first answer: the last question counts', async () => {
  const c = await client();
  c.picks.resetPicks();
  await settled();
  c.picks.pick('ANKARA', ['LTAA15L']);
  c.picks.pick('ANKARA', ['LTAA15U']);
  await settled();
  assert.deepEqual(draftOf(c), ['LTAA15L', 'LTAA15U']);
  assert.ok(c.picks.picked().answers.ANKARA.addable.includes('LTAA14L'));
});

test('ALL SECTORS leaves out what somebody holds, and what hangs apart because of it', async () => {
  const c = await client({ held: { LTAA15L: 'MAGIC', LTAA15U: 'MAGIC' } });
  await c.picks.pickOnly('ANKARA', directory.positionsOf('ANKARA'));
  assert.equal(draftOf(c).includes('LTAA15L'), false);
  assert.ok(draftOf(c).length > 30);
});

test('a held Position is asked for with SIGN ON; the ask over, it is not asked for any more', async () => {
  const c = await client({ held: { GC: 'MAGIC' } });
  c.picks.resetPicks();
  c.picks.pick('INCIRLIK', ['GC']);
  assert.equal(c.picks.picked().asked.has('GC'), true);
  assert.deepEqual(c.picks.pendingChanges(), { positions: [], asks: [{ facilityId: 'INCIRLIK', signedOn: ['GC'] }] });
  c.picks.submitPicks();
  assert.deepEqual(c.sent.filter(m => m.type === 'efsp-position-ask').map(m => m.positions), [['GC']]);
  c.asks([{ id: 'a', facilityId: 'INCIRLIK', from: 'me', to: 'MAGIC', positions: ['GC'], along: [] }]);
  assert.deepEqual(c.picks.pendingChanges().asks, []);
  c.asks([]);
  assert.equal(c.picks.picked().asked.size, 0);
});

test('OBS takes a held Position without asking', async () => {
  const c = await client({ held: { GC: 'MAGIC' } });
  c.picks.resetPicks();
  c.picks.watch('INCIRLIK', 'GC');
  c.picks.followStaffing();
  assert.deepEqual(draftOf(c, 'INCIRLIK'), ['GC']);
  assert.equal(c.picks.picked().asked.size, 0);
});

test('a start picks the last Positions; one somebody holds by now is left out, and so is what hung on it', async () => {
  const c = await client({ last: { ANKARA: ['LTAA14L', 'LTAA15L', 'LTAA17L'], INCIRLIK: ['AP'] }, held: { LTAA15L: 'MAGIC' } });
  c.picks.pickLast();
  await settled();
  assert.deepEqual([draftOf(c), draftOf(c, 'INCIRLIK')], [['LTAA14L'], ['AP']]);
  assert.deepEqual(declared(c), []);
});

test('somebody takes a picked Position before SIGN ON: it is not picked any more; a given one is mine', async () => {
  const c = await client();
  c.picks.resetPicks();
  c.picks.pick('INCIRLIK', ['GC']);
  c.picks.pick('INCIRLIK', ['LC']);
  c.staffed({ GC: 'MAGIC' });
  c.picks.followStaffing();
  assert.deepEqual(draftOf(c, 'INCIRLIK'), ['LC']);
  c.ack('NICOSIA', ['NIC']);
  c.picks.followStaffing();
  assert.deepEqual([draftOf(c, 'NICOSIA'), draftOf(c, 'INCIRLIK')], [['NIC'], ['LC']]);
  c.ack('NICOSIA', []);
  c.picks.followStaffing();
  assert.deepEqual(draftOf(c, 'NICOSIA'), []);
});

test('a window whose controller the server still has signed on has those Positions; one that declared its own does not', async () => {
  const c = await client({ held: { AP: 'me' }, coverage: [{ facilityId: 'INCIRLIK', positionId: 'AP', isPrimary: true }] });
  assert.deepEqual(c.picks.signedOnNow(), { INCIRLIK: ['AP'] });
});

test('after a reconnect a sector somebody took stays, as Observer; a Position of a Facility without the rule goes', async () => {
  const c = await client();
  const coverage = (list) => c.ws.noteCoveragePositions(list);
  c.ws.sendEfspSetPositions('ANKARA', ['LTAA14L', 'LTAA15L', 'LTAA16L']);
  c.ws.sendEfspSetPositions('INCIRLIK', ['GC', 'LC']);
  c.ack('ANKARA', ['LTAA14L', 'LTAA15L', 'LTAA16L']);
  c.ack('INCIRLIK', ['GC', 'LC']);
  const all = [['ANKARA', 'LTAA14L'], ['ANKARA', 'LTAA15L'], ['ANKARA', 'LTAA16L'], ['INCIRLIK', 'GC'], ['INCIRLIK', 'LC']].map(([facilityId, positionId]) => ({ facilityId, positionId, isPrimary: true }));
  coverage(all);
  c.ws.redeclareEfspPositions();
  c.ack('ANKARA', ['LTAA14L', 'LTAA15L', 'LTAA16L']);
  c.ack('INCIRLIK', ['GC', 'LC']);
  c.sent.length = 0;
  coverage(all.map(p => ({ ...p, isPrimary: !['LTAA15L', 'GC'].includes(p.positionId) })));
  assert.deepEqual(declared(c), [['INCIRLIK', ['LC']]]);
});

test('with the connection down a click leaves the picks as they were, says why, and asks once more at most', async () => {
  const c = await client();
  c.picks.resetPicks();
  await settled();
  c.picks.pick('ANKARA', ['LTAA15L']);
  await settled();
  let tries = 0;
  c.ws.setEfspSender('_sendEfsp', () => { if (++tries > 20) throw new Error('asks for ever'); return false; });
  c.picks.pick('ANKARA', ['LTAA14L']);
  await settled();
  assert.ok(tries <= 2, `${tries} questions`);
  assert.deepEqual(draftOf(c), ['LTAA15L']);
  assert.notEqual(c.picks.pickLine(), '');
});
