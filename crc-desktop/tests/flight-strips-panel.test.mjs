/* The STRIPS panel (STATE-MODEL-PLAN-S3 Task 8) over the real server's frames: what is a button and what is text, whose
   request button shows, the runway chips, and that a change redraws the changed strip alone. */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { freshGraph } from './helpers/fresh-graph.mjs';
import { wireKit } from '../../crc-sync/tests/helpers/flight-wire-kit.mjs';
import { shippedTopology } from './helpers/topology-fixture.mjs';

const require = createRequire(import.meta.url);
const { makeElement, descendants } = require('./helpers/dom-stub.js');
const wire = (f) => JSON.parse(JSON.stringify(f));

/** The panel of one session with `hats`, and the other sessions' hands. */
async function panel(hats, opts) {
  const g = freshGraph();
  const root = makeElement('div');
  document.getElementById = (id) => (id === 'strips-panel' ? root : null);
  document.createElement = makeElement;
  const efsp = await g.import('panels/efsp/efsp-ws.js');
  const sent = [];
  efsp.setEfspSender('_sendEfsp', (m) => { sent.push(wire(m)); return true; });
  (await g.import('panels/efsp/facility-topology.js')).setFacilityTopology(shippedTopology());
  const { dispatchEfspMessage } = await g.import('panels/efsp/efsp-message-registry.js');
  await g.import('panels/flight/flight-messages.js');
  const selection = await g.import('panels/flight/selection.js');
  const { initStripsPanel } = await g.import('panels/flight/strips-panel.js');
  const w = wireKit(opts);
  const me = w.session('alice', hats);
  initStripsPanel();
  dispatchEfspMessage(wire(me.snapshot));
  const act = (session, type, body) => { const r = w.ok(session, type, body); for (const f of r.out.get(me)) dispatchEfspMessage(f); return r; };
  const all = () => descendants(root);
  const strip = (id, hat) => all().find(e => e.dataset.strip === `${id}@${hat}`);
  const text = (el) => [el.textContent, ...el.children.map(text)].filter(Boolean).join(' ');
  return { efsp, w, me, act, sent, all, strip, text, selection, root,
    field: (id, hat, fact) => descendants(strip(id, hat)).find(e => e.dataset.fact === fact),
    buttons: (id, hat) => descendants(strip(id, hat)).filter(e => e.tagName === 'button'),
    create: (s, hat, callsign, over = {}) => { act(s, 'flight-create', { hat, callsign, rules: 'IFR', airborne: false, ...over }); return w.flightNamed(callsign).id; } };
}

test('the request button is the addressee\'s alone; a click grants and waits for the server', async () => {
  for (const [hats, want] of [[['GC'], ['CD ▸']], [['CD'], []]]) {
    const p = await panel(hats);
    const cd = hats[0] === 'CD' ? p.me : p.w.session('bob', ['CD']);
    const f = p.create(cd, 'CD', 'VIPER11');
    p.act(cd, 'flight-entry', p.w.entry('CD', f, 'HO GC', 'control'));
    const asks = p.buttons(f, hats[0]).filter(b => b.className.includes('strip-request'));
    assert.deepEqual(asks.map(b => b.textContent), want, hats[0]);
    if (!asks.length) continue;
    asks[0].fire('click');
    asks[0].fire('click');
    const grants = p.sent.filter(m => m.type === 'flight-answer');
    assert.equal(grants.length, 1, 'one grant while the answer is under way');
    assert.deepEqual([grants[0].hat, grants[0].answer, grants[0].requestId], ['GC', 'grant', p.w.openTo('GC')[0].id]);
  }
});

test('a fact this hat may write is a button, one it may not is text with the reason as its tooltip', async () => {
  const p = await panel(['CD', 'GC']);
  const f = p.create(p.me, 'CD', 'VIPER11');
  assert.equal(p.field(f, 'CD', 'clearance').tagName, 'button');
  assert.equal(p.field(f, 'CD', 'clearance').textContent, 'CLNC');
  p.act(p.me, 'flight-entry', p.w.entry('CD', f, '120', 'vertical'));
  p.act(p.me, 'flight-entry', p.w.entry('CD', f, 'HO GC', 'control'));
  const at = p.strip(f, 'GC') ? 'GC' : null;
  assert.equal(at, 'GC');
  const alt = p.field(f, 'GC', 'vertical');
  assert.equal(alt.textContent, '120');
  const other = await panel(['GC']);
  const cd = other.w.session('bob', ['CD']);
  const f2 = other.create(cd, 'CD', 'VIPER11');
  other.act(cd, 'flight-entry', other.w.entry('CD', f2, '120', 'vertical'));
  other.act(cd, 'flight-entry', other.w.entry('CD', f2, 'HO GC', 'control'));
  const read = other.field(f2, 'GC', 'vertical');
  assert.notEqual(read.tagName, 'button');
  assert.match(read.title, /CD/);
  assert.equal(other.field(f2, 'GC', 'clearance'), undefined, 'nothing to say and nothing to write: not drawn');
});

test('a dimmed strip has no field to click', async () => {
  const { stripElement } = await freshGraph().import('panels/flight/strip-view.js');
  const model = { key: 'f1@LC', id: 'f1', hat: 'LC', dimmed: true, mine: false, colour: null, holder: 'AP', callsign: 'X', typeLine: '', rules: '',
    fields: [{ fact: 'vertical', text: '120', old: null, label: 'ALT', writable: false, tone: '', tip: 'AP holds control' }], marks: [], route: null, remarks: '', requests: [], checkIn: false };
  const el = stripElement(model, {});
  assert.equal(descendants(el).filter(e => e.tagName === 'button' && e.dataset.fact).length, 0);
});

test('the header: every hat the server covers, the runways, amber only for a required release or a runway not open', async () => {
  const p = await panel(['AP', 'LC']);
  const head = p.all().find(e => e.className === 'strips-head');
  assert.match(p.text(head), /LC AP|AP LC/);
  const chip = (end) => p.all().find(e => e.dataset.runwayEnd === end);
  assert.equal(chip('LTAG/05').textContent, '05');
  assert.equal(chip('LTAG/05').className.includes('attn'), false);
  p.act(p.me, 'flight-entry', { hat: 'AP', subjectId: 'LTAG/05', text: 'RQD', basedOnVersion: 0 });
  assert.equal(chip('LTAG/05').textContent, '05 REL RQD');
  assert.ok(chip('LTAG/05').className.includes('attn'));
  assert.equal(chip('LTAG/23').className.includes('attn'), false);
  p.act(p.me, 'flight-entry', { hat: 'LC', subjectId: 'LTAG/05-23', text: 'CLSD', basedOnVersion: 0 });
  assert.equal(chip('LTAG/23').textContent, '23 CLSD');
  assert.ok(chip('LTAG/23').className.includes('attn'));
});

test('the sections of the hat are drawn even when empty; the hat is named when there are several', async () => {
  const one = await panel(['GC']);
  const heads = (p) => p.all().filter(e => e.className === 'strips-section').map(e => e.textContent);
  assert.deepEqual(heads(one), ['OUTBOUND', 'INBOUND']);
  const two = await panel(['CD', 'GC']);
  assert.deepEqual(heads(two).slice(-2), ['GC OUTBOUND', 'GC INBOUND']);
});

test('a change replaces the changed strip alone, and a click selects without redrawing', async () => {
  const p = await panel(['CD']);
  const f = p.create(p.me, 'CD', 'VIPER11');
  const g = p.create(p.me, 'CD', 'COLT21');
  const [a, b] = [p.strip(f, 'CD'), p.strip(g, 'CD')];
  p.act(p.me, 'flight-entry', p.w.entry('CD', f, '120', 'vertical'));
  assert.notEqual(p.strip(f, 'CD'), a);
  assert.equal(p.strip(g, 'CD'), b);
  b.fire('click');
  assert.deepEqual(p.selection.selectedStrip(), { id: g, hat: 'CD' });
  assert.equal(p.strip(g, 'CD'), b);
  assert.equal(b.dataset.selected, 'true');
  assert.equal(p.strip(f, 'CD').dataset.selected, 'false');
});

test('a sign-on notice is shown on the panel\'s line', async () => {
  const p = await panel(['CD']);
  const line = p.all().find(e => e.className === 'strips-line');
  p.efsp.sendEfspSetPositions('INCIRLIK', ['CD', 'GC']);
  p.efsp.redeclareEfspPositions();
  p.efsp.noteEfspPositionsAck({ facilityId: 'INCIRLIK', signedOn: ['CD'] });
  assert.equal(line.textContent, 'Reconnected: GC could not be signed on again');
});

test('while the pointer is over the list the order stands still', async () => {
  const p = await panel(['CD']);
  const f = p.create(p.me, 'CD', 'VIPER11');
  const g = p.create(p.me, 'CD', 'COLT21');
  const order = () => p.all().map(e => e.dataset.strip).filter(Boolean);
  assert.deepEqual(order(), [`${f}@CD`, `${g}@CD`]);
  const list = p.all().find(e => e.className === 'strips-list');
  list.fire('pointerenter');
  p.act(p.me, 'flight-view', { hat: 'CD', subjectId: g, order: 0 });
  assert.deepEqual(order(), [`${f}@CD`, `${g}@CD`]);
  list.fire('pointerleave');
  assert.deepEqual(order(), [`${g}@CD`, `${f}@CD`]);
});
