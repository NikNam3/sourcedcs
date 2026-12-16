/* The command line and the valid words (STATE-MODEL-PLAN-S3 Task 9), on the real server's wire: keys in, messages out. */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { stripsPanel } from './helpers/strips-panel-kit.mjs';

const tick = () => new Promise(r => setImmediate(r));
const ready = async (hats, opts) => {
  const p = await stripsPanel(hats, { answering: true, ...opts });
  const id = p.create(p.me, hats[0], 'VIPER11');
  p.selection.selectStrip(id, hats[0]);
  await tick();
  return { ...p, id };
};

test('Enter sends the word on the version read; ok empties the line', async () => {
  const p = await ready(['CD']);
  p.type('C'); p.key('Enter'); await tick();
  const sent = p.sent.filter(m => m.type === 'flight-entry');
  assert.deepEqual(sent.map(m => [m.hat, m.subjectId, m.text, m.basedOn.facts.clearance]), [['CD', p.id, 'C', 0]]);
  assert.equal(p.input.value, '');
  assert.equal(p.w.store.world().flights[p.id].facts.clearance.state, 'CLEARED');
});

test('a refusal keeps the text and names the callsign; another strip drops it, but never a fresh text', async () => {
  const p = await ready(['CD']);
  const other = p.create(p.me, 'CD', 'COLT21');
  p.type('TO 05'); p.key('Enter'); await tick();
  assert.equal(p.input.value, 'TO 05');
  assert.match(p.line.textContent, /^VIPER11 TO 05: /);
  p.selection.selectStrip(other, 'CD');
  assert.equal(p.input.value, '');
  assert.equal(p.line.textContent, '');
  p.type('12');
  p.selection.selectStrip(p.id, 'CD');
  assert.equal(p.input.value, '12');
});

test('a text typed before another strip was selected is based on that strip', async () => {
  const p = await ready(['CD']);
  const other = p.create(p.me, 'CD', 'COLT21');
  p.act(p.me, 'flight-entry', p.w.entry('CD', other, '240'));
  p.type('120');
  p.selection.selectStrip(other, 'CD');
  p.key('Enter'); await tick();
  assert.equal(p.line.textContent, '');
  assert.equal(p.w.store.world().flights[other].facts.vertical.values.alt, 120);
});

test('Review Focus 1 and 2: a change while typing leaves the line; the entry is still based on what was read', async () => {
  const p = await ready(['CD']);
  p.type('120');
  p.act(p.me, 'flight-entry', p.w.entry('CD', p.id, '240'));
  assert.equal(p.input.value, '120');
  assert.equal(p.selection.selectedStrip().id, p.id);
  p.key('Enter'); await tick();
  assert.equal(p.input.value, '120', 'the text stays');
  assert.equal(p.line.textContent, 'VIPER11 120: changed meanwhile');
  p.type('130'); p.key('Enter'); await tick();
  assert.equal(p.input.value, '', 'typed again after reading it');
});

test('a stale entry is refused once: Enter again, after the new value was read, enters it', async () => {
  const p = await ready(['CD']);
  p.type('120');
  p.act(p.me, 'flight-entry', p.w.entry('CD', p.id, '240'));
  p.key('Enter'); await tick();
  assert.equal(p.line.textContent, 'VIPER11 120: changed meanwhile');
  p.key('Enter'); await tick();
  assert.equal(p.input.value, '');
  assert.equal(p.line.textContent, '');
  assert.equal(p.w.store.world().flights[p.id].facts.vertical.values.alt, 120);
});

test('Space grants, checks in, then goes to the strip that waits longest', async () => {
  const p = await stripsPanel(['GC'], { answering: true });
  const cd = p.w.session('bob', ['CD']);
  const a = p.create(cd, 'CD', 'VIPER11');
  p.act(cd, 'flight-entry', p.w.entry('CD', a, 'GC'));
  p.key(' ');
  assert.deepEqual(p.selection.selectedStrip(), { id: a, hat: 'GC' });
  p.key(' '); await tick();
  const facts = () => p.w.store.world().flights[a].facts;
  assert.equal(p.w.openTo('GC').length, 0);
  assert.equal(facts().control.values.holder, 'GC');
  assert.equal(facts().frequency.state, 'SENT');
  p.key(' '); await tick();
  assert.equal(facts().frequency.state, 'ON_FREQUENCY');
});

test('on an empty line the arrows move the selection, Ctrl+Z undoes, Esc lets go', async () => {
  const p = await ready(['CD']);
  const other = p.create(p.me, 'CD', 'COLT21');
  p.key('ArrowDown');
  assert.equal(p.selection.selectedStrip().id, other);
  p.key('ArrowDown');
  assert.equal(p.selection.selectedStrip().id, p.id);
  p.key('ArrowUp');
  assert.equal(p.selection.selectedStrip().id, other);
  p.act(p.me, 'flight-entry', p.w.entry('CD', other, '240'));
  p.key('z', { ctrlKey: true }); await tick();
  assert.equal(p.w.store.world().flights[other].facts.vertical.state === 'ASSIGNED' && p.w.store.world().flights[other].facts.vertical.values.alt === 240, false);
  p.key('Escape');
  assert.equal(p.selection.selectedStrip(), null);
});

test('Tab and the arrows move through the chips; Enter takes one, an open one goes into the line', async () => {
  const p = await ready(['CD']);
  p.type('M');
  assert.ok(p.chips().length > 1, p.chips().join());
  p.key('Tab');
  const first = p.chipOn();
  p.key('ArrowDown');
  assert.notEqual(p.chipOn(), first);
  p.key('ArrowUp');
  assert.equal(p.chipOn(), first);
  p.type('C V');
  p.key('Tab');
  assert.equal(p.chipOn(), 'C VIA …');
  p.key('Enter');
  assert.equal(p.input.value, 'C VIA ');
  p.key('Escape');
  assert.equal(p.input.value, '');
  assert.equal(p.selection.selectedStrip().id, p.id, 'the first Esc empties the line');
});

test('a callsign and a word in one line, from no selection', async () => {
  const p = await ready(['CD']);
  p.selection.clearSelection();
  p.type('V11 C'); p.key('Enter'); await tick(); await tick();
  assert.equal(p.w.store.world().flights[p.id].facts.clearance.state, 'CLEARED');
  assert.equal(p.selection.selectedStrip().id, p.id);
  assert.equal(p.input.value, '');
});

test('a runway word goes to the place at the hat that may write it', async () => {
  const p = await stripsPanel(['AP', 'LC'], { answering: true });
  p.type('05 HFR'); p.key('Enter'); await tick();
  assert.equal(p.w.store.world().places['LTAG/05'].facts.releaseSwitch.state, 'REQUIRED');
  p.type('05 CLSD'); p.key('Enter'); await tick();
  assert.equal(p.w.store.world().places['LTAG/05-23'].facts.runwayStatus.state, 'CLOSED');
});

test('Review Focus 4: a CHOOSE offers whole entries; the one picked is sent', async () => {
  const p = await ready(['CD'], { answering: false });
  p.type('ILS 05'); p.key('Enter');
  const m = p.sent.filter(x => x.type === 'flight-entry').at(-1);
  p.dispatch({ version: 1, type: 'flight-ack', clientMutationId: m.clientMutationId, ok: false,
    refusal: { code: 'CHOOSE', detail: 'field', candidates: ['LTAN/05', 'LTAZ/05'], entries: ['ILS LTAN/05', 'ILS LTAZ/05'] } });
  await tick();
  assert.deepEqual(p.chips(), ['ILS LTAN/05', 'ILS LTAZ/05']);
  assert.equal(p.chipOn(), undefined, 'none is taken by itself');
  p.key('Tab'); p.key('Tab'); p.key('Enter');
  assert.equal(p.sent.filter(x => x.type === 'flight-entry').at(-1).text, 'ILS LTAZ/05');
});

test('Review Focus 5: a lost connection says so and keeps the text', async () => {
  const p = await ready(['CD'], { answering: false });
  p.type('C'); p.key('Enter');
  p.efsp.orphanEfspAcks(); await tick();
  assert.equal(p.input.value, 'C');
  assert.equal(p.line.textContent, 'VIPER11 C: connection lost, no answer');
});

test('the words are asked for at the selection and after a change of that strip; a late answer for another is dropped', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const p = await stripsPanel(['CD'], { answering: false });
  const a = p.create(p.me, 'CD', 'VIPER11');
  const b = p.create(p.me, 'CD', 'COLT21');
  const asked = () => p.sent.filter(m => m.type === 'flight-suggest');
  p.selection.selectStrip(a, 'CD');
  p.selection.selectStrip(b, 'CD');
  assert.deepEqual(asked().map(m => m.subjectId), [a, b]);
  p.answer(asked()[1]); await tick();
  const ofB = p.suggestions.currentWords();
  assert.ok(ofB.length > 0);
  p.answer(asked()[0]); await tick();
  assert.equal(p.suggestions.currentWords(), ofB, 'the answer for VIPER11 came too late');
  p.act(p.me, 'flight-entry', p.w.entry('CD', a, '120'));
  t.mock.timers.tick(200);
  assert.equal(asked().length, 2, 'another strip changed');
  p.act(p.me, 'flight-entry', p.w.entry('CD', b, '120'));
  p.act(p.me, 'flight-entry', p.w.entry('CD', b, '130'));
  assert.equal(asked().length, 2);
  t.mock.timers.tick(150);
  assert.equal(asked().length, 3, 'once, after the last change');
});

test('an entry another own hat may make goes in as that hat; one that is somebody else\'s is refused', async () => {
  for (const [hats, want] of [[['LC', 'GC'], 'GC'], [['LC'], null]]) {
    const p = await stripsPanel(hats, { answering: true, over: { mayCreate: () => true } });
    const id = p.create(p.me, 'LC', 'DUKE1', { rules: 'VFR', airborne: true });
    p.act(p.me, 'flight-entry', p.w.entry('LC', id, 'LD 05'));
    p.act(p.me, 'flight-entry', p.w.entry('LC', id, 'LND'));
    p.selection.selectStrip(id, 'LC');
    p.type('PRK'); p.key('Enter');
    await new Promise(r => setTimeout(r, 20));
    assert.deepEqual(p.sent.filter(m => m.type === 'flight-entry').map(m => m.hat), ['LC'], 'one message: which hat is the server\'s to say');
    assert.equal(p.w.store.items(id).at(-1).hat, want ?? 'LC');
    assert.equal(p.text(p.line).includes('GC may'), want === null);
  }
});

test('a fix typed alone is direct, offered or not; a receiver typed alone is the contact', async () => {
  const p = await stripsPanel(['AP'], { answering: true, over: { mayCreate: () => true } });
  const id = p.create(p.me, 'AP', 'VIPER11', { airborne: true });
  p.selection.selectStrip(id, 'AP');
  await tick();
  const facts = () => p.w.store.world().flights[id].facts;
  assert.ok(!p.suggestions.currentWords().some(w => w.text === 'TARSU'), 'no route names it');
  p.act(p.me, 'flight-entry', p.w.entry('AP', id, 'H090'));
  p.type('TARSU'); p.key('Enter'); await tick();
  assert.equal(p.line.textContent, '');
  assert.deepEqual([facts().lateral.state, facts().lateral.values.fix], ['DIRECT', 'TARSU']);
  p.type('LC'); p.key('Enter'); await tick();
  assert.equal(p.w.openTo('LC').length, 1);
});

const airborne = async (opts = {}) => {
  const p = await stripsPanel(['AP'], { answering: true, over: { mayCreate: () => true }, ...opts });
  const id = p.create(p.me, 'AP', 'VIPER11', { airborne: true });
  p.selection.selectStrip(id, 'AP');
  await tick();
  return { ...p, id, facts: () => p.w.store.world().flights[id].facts, asked: () => p.sent.filter(m => m.type === 'flight-suggest').map(m => m.text ?? '') };
};

test('several actions in one line, Enter, one undo (H290)', async () => {
  const p = await airborne();
  const content = () => ['lateral', 'vertical', 'speed'].map(f => [p.facts()[f].state, p.facts()[f].values]);
  const before = content();
  p.type('l090 060 s210'); p.key('Enter'); await tick();
  assert.equal(p.line.textContent, '');
  assert.equal(p.input.value, '');
  const said = () => [p.facts().lateral.values.heading, p.facts().vertical.values.alt, p.facts().speed.values.kt];
  assert.deepEqual(said(), [90, 60, 210]);
  p.key('z', { ctrlKey: true }); await tick();
  assert.deepEqual(content(), before);
});

test('a line refused stays whole; the message names the action (H290)', async () => {
  const p = await airborne();
  p.type('L090 060 S210 S250'); p.key('Enter'); await tick();
  assert.equal(p.input.value, 'L090 060 S210 S250');
  assert.equal(p.line.textContent, 'VIPER11 S250: replaces S210');
  assert.equal(p.facts().speed.state, 'NONE');
});

test('a finished word asks for the next ones, once; a chip keeps what is typed in front of it (H290)', async () => {
  const p = await airborne();
  const before = p.asked().length;
  for (const t of ['L', 'L0', 'L090', 'L090 ', 'L090 I', 'L090 IL']) p.type(t);
  await tick();
  assert.deepEqual(p.asked().slice(before), ['L090']);
  assert.ok(p.chips().includes('ILS 05'), p.chips().join());
  p.key('Tab'); while (p.chipOn() !== 'ILS 05') p.key('ArrowDown');
  p.key('Enter'); await tick();
  assert.equal(p.sent.filter(m => m.type === 'flight-entry').at(-1).text, 'L090 ILS 05');
  assert.equal(p.facts().lateral.state, 'APPROACH_CLEARED');
});

test('an open chip puts the whole line back; a line for another strip asks nothing here (H290)', async () => {
  const p = await airborne();
  p.type('060 V'); await tick();
  p.key('Tab'); while (p.chipOn() !== 'VIA …') p.key('ArrowDown');
  p.key('Enter');
  assert.equal(p.input.value, '060 VIA ');
  const n = p.asked().length;
  p.type('V11 060 '); p.type('05 HFR '); await tick();
  assert.deepEqual(p.asked().slice(n).filter(Boolean), []);
});

test('the strip changes under a typed line: its words are asked again with the line (H290)', async () => {
  const p = await airborne();
  p.type('060 I'); await tick();
  const n = p.asked().length;
  p.act(p.me, 'flight-entry', p.w.entry('AP', p.id, 'S210'));
  await new Promise(r => setTimeout(r, 200));
  assert.deepEqual(p.asked().slice(n).sort(), ['', '060']);
});

test('a callsign and several actions from no selection, the last word completed (H290)', async () => {
  const p = await ready(['CD']);
  p.selection.clearSelection();
  p.type('V11 120 C'); p.key('Enter'); for (let i = 0; i < 6; i++) await tick();
  assert.equal(p.line.textContent, '');
  assert.equal(p.w.store.world().flights[p.id].facts.clearance.state, 'CLEARED');
});

const AIRSPACES = { version: 1, type: 'airspace-snapshot', state: 'OK', rows: [], words: { MOAE: ['HOT'], MOAN: ['COLD'] },
  areas: [['MOAE', 'MOA EAST'], ['MOAN', 'MOA NORTH'], ['MOAW', 'MOA WEST']].map(([id, name]) => ({ id, name, kind: 'AREA', type: 'MOA', bookable: true })) };
const areaPanel = async (selected) => {
  const p = selected ? await ready(['CD'], { answering: false }) : await stripsPanel(['CD']);
  p.dispatch(AIRSPACES);
  const changes = () => p.sent.filter(m => m.type === 'airspace-change');
  return { ...p, changes, ack: async (more) => { p.dispatch({ version: 1, type: 'airspace-ack', clientMutationId: changes().at(-1).clientMutationId, ...more }); await tick(); } };
};

test('an area line goes to the airspaces, with a strip selected or not, and empties the line when it was taken', async () => {
  for (const selected of [true, false]) {
    const p = await areaPanel(selected);
    p.type('moae hot 090b180'); p.key('Enter'); await tick();
    assert.deepEqual(p.changes().map(m => m.change), [{ kind: 'line', text: 'MOAE HOT 090B180' }]);
    assert.equal(p.sent.filter(m => m.type === 'flight-entry').length, 0);
    assert.equal(p.input.value, 'moae hot 090b180', 'until the server has answered');
    await p.ack({ ok: true });
    assert.equal(p.input.value, '');
  }
});

test('the words of the areas this session may change are offered; the name alone says nothing is done', async () => {
  const p = await areaPanel(false);
  p.type('MOA');
  assert.deepEqual(p.chips(), ['MOAE HOT', 'MOAN COLD']);
  p.type('MOAE');
  assert.deepEqual(p.chips(), ['MOAE HOT']);
  p.key('Enter'); await tick();
  assert.deepEqual(p.changes(), []);
  assert.equal(p.line.textContent, 'MOAE what?');
  p.key('Tab'); p.key('Enter'); await tick();
  assert.deepEqual(p.changes().at(-1).change, { kind: 'line', text: 'MOAE HOT' });
  await p.ack({ ok: true });
  p.type('MOAE');
  p.dispatch({ ...AIRSPACES, type: 'airspace-delta', words: { MOAE: ['COLD'] } });
  assert.deepEqual(p.chips(), ['MOAE COLD'], 'the area went hot meanwhile');
});

test('a refused area line stays and says why; a CHOOSE offers whole lines', async () => {
  const p = await areaPanel(true);
  p.type('MOAE COLD'); p.key('Enter'); await tick();
  await p.ack({ ok: false, refusal: { code: 'AIRSPACE_COLD', detail: 'MOAE is cold' } });
  assert.equal(p.input.value, 'MOAE COLD');
  assert.equal(p.line.textContent, 'MOAE is cold');
  p.key('Enter'); await tick();
  await p.ack({ ok: false, refusal: { code: 'CHOOSE', candidates: ['MOAE COLD 050B150', 'MOAE COLD 160B250'] } });
  assert.deepEqual(p.chips(), ['MOAE COLD 050B150', 'MOAE COLD 160B250']);
  p.key('Tab'); p.key('Tab'); p.key('Enter'); await tick();
  assert.deepEqual(p.changes().at(-1).change, { kind: 'line', text: 'MOAE COLD 160B250' });
});
