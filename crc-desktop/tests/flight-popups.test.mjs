/* The strip popups (STATE-MODEL-PLAN-S3 Task 10) over the real server's wire: the field editors, the route, the menu, the
   runway chip, a new strip, the drag. */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { stripsPanel } from './helpers/strips-panel-kit.mjs';

const tick = async () => { for (let i = 0; i < 4; i++) await new Promise(r => setImmediate(r)); };
const FILED = { route: 'LTAG DCT TARSU DCT KEMER LTAI', altitude: '240', departure: 'LTAG', destination: 'LTAI', eobtReal: null, eobtMission: null };
async function ready(hats, opts = {}) {
  const p = await stripsPanel(hats, { answering: true, ...opts });
  const id = p.create(p.me, hats[0], 'VIPER11');
  const facts = () => p.w.store.world().flights[id].facts;
  return { ...p, id, hat: hats[0], facts, sentOf: (type) => p.sent.filter(m => m.type === type),
    async edit(fact) { p.field(id, hats[0], fact).fire('click'); await tick(); },
    async menu() { p.buttons(id, hats[0]).find(b => b.className === 'strip-menu').fire('click'); await tick(); },
    async submit(value) { const f = p.popupField(); f.value = value; f.fire('input'); f.fire('keydown', { key: 'Enter' }); await tick(); } };
}

test('Esc and an outside click close it and send nothing; one is open at a time', async () => {
  const p = await ready(['CD']);
  await p.edit('vertical');
  assert.ok(p.popup());
  p.docKey('Escape');
  assert.equal(p.popup(), null);
  await p.edit('vertical');
  await p.edit('clearance');
  assert.equal(p.body.children.filter(c => c.className === 'strips-popup').length, 1);
  p.backdrop().fire('mousedown');
  assert.equal(p.popup(), null);
  assert.equal(p.backdrop(), null);
  assert.equal(p.sentOf('flight-entry').length, 0);
});

test('a commit closes it; a refusal stays in it with the text', async () => {
  const p = await ready(['CD']);
  await p.edit('vertical');
  await p.submit('999999');
  assert.ok(p.popup());
  assert.match(p.text(p.popup()), /not an entry/);
  assert.equal(p.popupField().value, '999999');
  assert.equal(p.line.textContent, '', 'said once, where it happened');
  await p.submit('120');
  assert.equal(p.popup(), null);
  assert.equal(p.facts().vertical.values.alt, 120);
});

test('an answer that comes late closes only the popup it was sent from', async () => {
  const p = await ready(['CD'], { answering: false });
  await p.edit('vertical');
  await p.submit('120');
  const late = p.sentOf('flight-entry').at(-1);
  await p.edit('clearance');
  const open = p.popup();
  assert.ok(open);
  p.answer(late);
  await tick();
  assert.equal(p.popup(), open, 'the clearance popup stays');
  assert.equal(p.facts().vertical.values.alt, 120);
});

test('a stale entry is refused once: Enter again, after the new value was read, enters it', async () => {
  const p = await ready(['CD']);
  await p.edit('vertical');
  const field = p.popupField();
  field.value = '120'; field.fire('input');
  p.act(p.me, 'flight-entry', p.w.entry('CD', p.id, '240'));
  field.fire('keydown', { key: 'Enter' }); await tick();
  assert.match(p.text(p.popup()), /changed meanwhile/);
  field.fire('keydown', { key: 'Enter' }); await tick();
  assert.equal(p.popup(), null);
  assert.equal(p.facts().vertical.values.alt, 120);
});

test('Review Focus 3: it closes when its flight leaves the list', async () => {
  const p = await ready(['CD']);
  await p.edit('vertical');
  p.act(p.me, 'flight-end', { hat: 'CD', subjectId: p.id });
  assert.equal(p.popup(), null);
});

test('a field editor offers the words of its fact alone; a chip is the entry', async () => {
  const p = await ready(['CD']);
  await p.edit('clearance');
  const offered = p.popupButtons();
  assert.ok(offered.includes('C'), offered.join());
  assert.ok(offered.every(t => /^(C|REL|VOID|HFR)( |$)/.test(t)), offered.join());
  p.press('C'); await tick();
  assert.equal(p.popup(), null);
  assert.equal(p.facts().clearance.state, 'CLEARED');
});

test('a bare number in the speed field is a speed', async () => {
  const p = await stripsPanel(['LC'], { answering: true });
  p.create(p.w.session('bob', ['CD']), 'CD', 'VIPER11', { airborne: true });
  const { fieldEntry } = await p.g.import('panels/flight/field-editor.js');
  assert.equal(fieldEntry('speed', '250'), 'S250');
  assert.equal(fieldEntry('speed', 'M80'), 'M80');
  assert.equal(fieldEntry('vertical', '250'), '250');
});

test('the route editor opens with the route selected, clears before the clearance and re-routes after it', async () => {
  const filed = { filed: { f1: FILED }, over: { filedPlan: () => ({ departure: 'LTAG', destination: 'LTAI', route: FILED.route }) } };
  const p = await ready(['CD'], filed);
  assert.equal(p.id, 'f1');
  await p.edit('lateral');
  const field = p.popupField();
  assert.equal(field.tagName, 'textarea');
  assert.equal(field.value, 'TARSU KEMER');
  assert.equal(field.selected, true);
  field.fire('keydown', { key: 'Enter' }); await tick();
  assert.equal(p.popup(), null);
  assert.equal(p.sentOf('flight-entry').length, 0, 'unchanged: nothing is sent');
  await p.edit('lateral');
  await p.submit('kemer tarsu');
  assert.equal(p.sentOf('flight-entry').at(-1).text, 'C VIA KEMER TARSU');
  assert.equal(p.facts().clearance.state, 'CLEARED', p.popup() && p.text(p.popup()));
  await p.edit('lateral');
  await p.submit('TARSU');
  assert.match(p.sentOf('flight-entry').at(-1).text, /^(VIA|C VIA) TARSU$/);
});

test('the menu: undo, drop, colours and remarks; Unable and Stand by only with a request', async () => {
  const p = await ready(['CD']);
  await p.menu();
  assert.deepEqual(p.popupButtons().filter(t => /[A-Z]/.test(t)).slice(-3), ['Undo Ctrl Z', 'Bind', 'Drop strip']);
  await p.submit('sort 2');
  assert.equal(p.sentOf('flight-view').at(-1).remarks, 'SORT 2');
  assert.match(p.text(p.strip(p.id, 'CD')), /SORT 2/);
  await p.menu();
  assert.equal(p.popupField().value, 'SORT 2');
  const colours = () => p.popup().children.flatMap(function all(c) { return [c, ...c.children.flatMap(all)]; }).filter(c => c.className === 'strips-colour');
  assert.equal(colours().length, 6);
  colours()[0].fire('click'); await tick();
  assert.match(p.sentOf('flight-view').at(-1).colour, /^#/);
  await p.menu();
  colours()[5].fire('click'); await tick();
  assert.equal(p.sentOf('flight-view').at(-1).colour, null);
  await p.menu();
  p.press('Drop'); await tick();
  assert.equal(p.strip(p.id, 'CD'), undefined);

  const gc = await stripsPanel(['GC'], { answering: true });
  const cd = gc.w.session('bob', ['CD']);
  const f = gc.create(cd, 'CD', 'COLT21');
  gc.act(cd, 'flight-entry', gc.w.entry('CD', f, 'HO GC'));
  gc.buttons(f, 'GC').find(b => b.className === 'strip-menu').fire('click'); await tick();
  assert.deepEqual(gc.popupButtons().slice(0, 2), ['Unable UN', 'Stand by SB']);
  gc.press('Unable'); await tick();
  assert.equal(gc.w.openTo('GC').length, 0);
});

test('Bind waits for a target; Unbind is there once it has one', async () => {
  const p = await ready(['CD']);
  const bind = await p.g.import('panels/flight/bind-pick.js');
  await p.menu();
  p.press('Bind'); await tick();
  assert.deepEqual(bind.bindingStrip(), { id: p.id, hat: 'CD' });
  assert.equal(p.popup(), null);
  p.act(p.me, 'flight-bind', { hat: 'CD', subjectId: p.id, trackId: 'T7' });
  assert.equal(bind.bindingStrip(), null, 'it has its target');
  await p.menu();
  p.press('Unbind'); await tick();
  assert.deepEqual(p.w.feed.calls.at(-1), [p.id, null]);
});

test('a runway chip offers what each place takes now; the choice is the entry', async () => {
  const p = await stripsPanel(['AP', 'LC'], { answering: true });
  p.all().find(e => e.dataset.runwayEnd === 'LTAG/05').fire('click'); await tick();
  const offered = p.popupButtons();
  assert.ok(offered.some(t => t.includes('05 HFR')) && offered.some(t => t.includes('05 CLSD')) && !offered.some(t => t.includes('05 X HFR')), offered.join());
  p.press('releases required'); await tick();
  assert.equal(p.popup(), null);
  assert.equal(p.w.store.world().places['LTAG/05'].facts.releaseSwitch.state, 'REQUIRED');
});

test('a new strip: on the ground or airborne as the topology says, selected when it is there', async () => {
  const p = await stripsPanel(['CD'], { answering: true });
  const add = () => p.all().find(e => e.className === 'strips-add');
  add().fire('click');
  const f = p.popupField();
  f.value = 'viper11 f16'; f.fire('keydown', { key: 'Enter' }); await tick();
  const m = p.sent.find(x => x.type === 'flight-create');
  assert.deepEqual([m.hat, m.callsign, m.rules, m.airborne, m.aircraft], ['CD', 'VIPER11', 'VFR', false, { type: 'F16' }]);
  assert.equal(p.popup(), null);
  assert.equal(p.selection.selectedStrip().id, p.w.flightNamed('VIPER11').id);
  add().fire('click');
  p.press('IFR'); p.press('airborne');
  const g = p.popupField();
  g.value = 'VIPER11'; g.fire('keydown', { key: 'Enter' }); await tick();
  const again = p.sent.filter(x => x.type === 'flight-create').at(-1);
  assert.deepEqual([again.rules, again.airborne], ['IFR', true]);
  assert.match(p.text(p.popup()), /callsign in use/);
  const gc = await stripsPanel(['GC'], {});
  assert.equal(gc.all().find(e => e.className === 'strips-add'), undefined);
});

test('a new strip of a controller with several hats: the one signed on at; with several of those the controller says', async () => {
  const p = await stripsPanel(['CD', 'LC', 'GC'], { answering: true, over: { mayCreate: () => true } });
  const { setSignedOnAt } = await p.g.import('panels/efsp/signed-on-state.js');
  const open = () => p.all().find(e => e.className === 'strips-add').fire('click');
  const enter = async (text) => { const f = p.popupField(); f.value = text; f.fire('keydown', { key: 'Enter' }); await tick(); };
  const made = () => p.sent.filter(x => x.type === 'flight-create').map(m => [m.hat, m.callsign]);
  setSignedOnAt('INCIRLIK', ['LC']); // it took CD and GC over
  open(); await enter('DUKE1');
  assert.deepEqual(made(), [['LC', 'DUKE1']]);
  setSignedOnAt('INCIRLIK', ['CD', 'LC']);
  p.selection.clearSelection();
  open(); await enter('DUKE2');
  assert.equal(made().length, 1, 'nothing is taken for the controller');
  assert.match(p.text(p.popup()), /which Position/);
  p.press('CD'); await enter('DUKE2');
  assert.deepEqual(made().at(-1), ['CD', 'DUKE2']);
  open(); await enter('DUKE3');
  assert.deepEqual(made().at(-1), ['CD', 'DUKE3'], 'the selected strip\'s');
});

test('a strip dropped on another takes its place; in another section nothing happens', async () => {
  const p = await ready(['CD']);
  const b = p.create(p.me, 'CD', 'COLT21');
  const c = p.create(p.me, 'CD', 'DUDE31');
  const order = () => p.all().map(e => e.dataset.strip).filter(Boolean).map(k => k.split('@')[0]);
  assert.deepEqual(order(), [p.id, b, c]);
  p.strip(c, 'CD').fire('dragstart');
  p.strip(p.id, 'CD').fire('drop'); await tick();
  assert.deepEqual(order(), [c, p.id, b]);
  assert.ok(p.sentOf('flight-view').every(m => Number.isInteger(m.order)));
  const before = p.sentOf('flight-view').length;
  p.strip(c, 'CD').fire('dragstart');
  p.strip(c, 'CD').fire('drop'); await tick();
  assert.equal(p.sentOf('flight-view').length, before, 'on itself: nothing');
  const { movedOrders } = await p.g.import('panels/flight/strip-drag.js');
  const rows = [{ strips: [{ key: 'a@CD' }] }, { strips: [{ key: 'b@CD' }] }];
  assert.equal(movedOrders(rows, 'a@CD', 'b@CD'), null);
});

test('the menu offers the airspace entries valid now, and the one picked is the entry', async () => {
  const area = (id, hot) => ({ id, rule: 'BLOCK', usingPositionId: 'CD', controllingPositionId: 'CTR', hot });
  const all = { MOAE: area('MOAE', [{ bookingId: 'b1', lo: 50, hi: 150, text: '5000-15000' }]), MOAN: area('MOAN', []) };
  const p = await ready(['CD'], { over: { airspace: (id) => all[id] ?? null, hotAirspaces: () => ['MOAE'] } });
  const entries = () => p.popupButtons().filter(t => /ENT/.test(t));
  await p.menu();
  assert.deepEqual(entries().map(t => t.split(' ').slice(-2).join(' ')), ['ENT MOAE'], 'neither the cold one nor the open word');
  p.press(p.popupButtons().find(t => /ENT MOAE/.test(t))); await tick();
  assert.equal(p.sentOf('flight-entry').at(-1).text, 'ENT MOAE');
  assert.equal(p.popup(), null);
  await new Promise(r => setTimeout(r, 200));
  await p.menu();
  assert.equal(entries().length, 1);
  assert.match(entries()[0], /X ENT MOAE/);
});

test('the menu sends the flight on: the next Position is its first entry, and nothing of it is on the strip', async () => {
  const p = await ready(['CD']);
  assert.equal(p.field(p.id, 'CD', 'frequency'), undefined, 'no button on the strip');
  await p.menu();
  assert.equal(p.popupButtons()[0], 'GC');
  assert.ok(!p.popupButtons().some(t => /^(CI|HO)( |$)/.test(t)), p.popupButtons().join());
  p.press('GC'); await tick();
  assert.equal(p.sentOf('flight-entry').at(-1).text, 'GC');
  assert.equal(p.popup(), null);
  assert.equal(p.w.openTo('GC').length, 1);
  await new Promise(r => setTimeout(r, 200));
  await p.menu();
  assert.ok(!p.popupButtons().some(t => /GC/.test(t)), 'it is on its way: not offered a second time');
});

test('an entry that went through with a note says it on the strip line: a frequency change with no handoff', async () => {
  const p = await ready(['CD']);
  const { enter } = await p.g.import('panels/flight/strip-actions.js');
  const ack = await enter('CD', p.id, 'FC AP');
  assert.equal(ack.ok, true);
  assert.equal(p.line.textContent, 'VIPER11 FC AP: frequency only, no handoff to AP');
  assert.equal((await enter('CD', p.id, '120')).ok, true);
  assert.equal(p.line.textContent, '', 'an entry with nothing to say clears it');
});
