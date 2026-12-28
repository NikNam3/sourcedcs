/* A contact and its strip (STATE-MODEL-PLAN-S3 Task 11): what the strip gives the data block, a click on the target, and
   binding a strip to a target. */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { stripsPanel } from './helpers/strips-panel-kit.mjs';
import { atcBlockLines } from '../app/public/js/track-label.js';

const tick = () => new Promise(r => setTimeout(r, 0));
const airborne = { airborne: true };

async function scope(hats, opts) {
  const p = await stripsPanel(hats, { answering: true, over: { mayCreate: () => true }, ...opts });
  return { ...p, facts: await p.g.import('panels/flight/contact-facts.js'), click: await p.g.import('panels/flight/contact-click.js'),
    bind: await p.g.import('panels/flight/bind-pick.js'), store: await p.g.import('panels/flight/flight-store.js'),
    atc: await p.g.import('atc-scope.js'), picture: await p.g.import('picture.js') };
}
const contact = (id, over = {}) => ({ id, domain: 'AIR', onGround: false, scheme: 'ATC', sources: ['PRIMARY', 'SSR'], lat: 37, lon: 35,
  label: { callsign: 'VIPER11', source: 'FLIGHT_DATA', tag: null, trackNumber: 'TN1' }, type: 'F16',
  ssr: { code: '4521', ident: false, emergency: null }, altitude: { ft: 12000, ref: 'QNH', source: 'MODE_C' }, iffOverride: null, ...over });

test('the block shows the assigned altitude, heading and code of the record, and the strip\'s remarks and colour', async () => {
  const p = await scope(['LC']);
  const id = p.create(p.me, 'LC', 'VIPER11', airborne);
  p.act(p.me, 'flight-bind', { hat: 'LC', subjectId: id, trackId: '7' });
  const infoOf = () => p.facts.contactFacts(p.store.flightByTrack('7'));
  assert.equal(infoOf().assigned.altFt, null);
  p.act(p.me, 'flight-entry', p.w.entry('LC', id, '060'));
  p.act(p.me, 'flight-entry', p.w.entry('LC', id, 'H250'));
  p.act(p.me, 'flight-view', { hat: 'LC', subjectId: id, remarks: 'LOW FUEL', colour: '#7fb2e5' });
  const info = infoOf();
  assert.deepEqual(info.assigned, { altFt: 6000, altBlock: null, hdg: 250, noTrend: false });
  assert.equal(info.assignedCode, p.store.flightRecord(id).beacon);
  assert.deepEqual([info.remarks, info.highlight], ['LOW FUEL', '#7fb2e5']);
  const lines = atcBlockLines(contact('7'), { kind: 'FDB', line0: [], l1Suffix: [], recipient: '' }, { speedKt: 280, ...info }).map(l => l.map(s => s.text).join(''));
  assert.deepEqual(lines.slice(0, 3), ['VIPER11', '120 28', '4521 A060↓ H250']);
  p.act(p.me, 'flight-entry', p.w.entry('LC', id, '080B120'));
  assert.deepEqual(infoOf().assigned.altBlock, { lowFt: 8000, highFt: 12000 });
});

test('the pilot is on my frequency from the call-in until sent away, whoever holds control', async () => {
  const p = await scope(['LC']);
  const id = p.create(p.me, 'LC', 'VIPER11', airborne);
  p.act(p.me, 'flight-bind', { hat: 'LC', subjectId: id, trackId: '7' });
  const record = p.store.flightRecord(id);
  const withFrequency = (state, position) => p.facts.contactFacts({ ...record,
    facts: { ...record.facts, frequency: { ...record.facts.frequency, state, values: { ...record.facts.frequency.values, position } } } }).onFrequency;
  assert.equal(withFrequency('ON_FREQUENCY', 'LC'), true);
  assert.equal(withFrequency('SENT', 'LC'), false, 'sent here, not called in yet');
  assert.equal(withFrequency('ON_FREQUENCY', 'AP'), false, 'mine, but still talking to somebody else');
  assert.equal(withFrequency('LOST', 'LC'), false);
});

test('a contact without a strip this session sees has no facts; its block stays limited', async () => {
  const p = await scope(['LC']);
  p.picture.tracks.set('7', contact('7'));
  assert.deepEqual(p.facts.contactFacts(null), { assigned: null, assignedCode: null, remarks: '', highlight: null, flightMark: '', rulesMark: '', speedText: '', onFrequency: false });
  assert.equal(p.atc.atcDisplay('7', contact('7')).view.kind, 'LDB');
});

test('a click on a target with a strip selects the strip and puts the cursor in the line; the selection names its target', async () => {
  const p = await scope(['LC']);
  const id = p.create(p.me, 'LC', 'VIPER11', airborne);
  p.act(p.me, 'flight-bind', { hat: 'LC', subjectId: id, trackId: '7' });
  let focused = 0;
  p.input.focus = () => { focused += 1; };
  assert.equal(p.facts.selectedTrack(), null);
  assert.equal(p.click.selectContact('9'), false);
  assert.equal(p.click.selectContact(7), true);
  assert.deepEqual([p.selection.selectedStrip(), focused], [{ id, hat: 'LC' }, 1]);
  assert.equal(p.facts.selectedTrack(), '7');
});

test('a click on a target offered to me accepts it, at the hat it is offered to', async () => {
  const p = await scope(['AP', 'GC']);
  const tower = p.w.session('bob', ['LC']);
  p.act(tower, 'flight-create', { hat: 'LC', callsign: 'VIPER11', rules: 'IFR', airborne: true });
  const { id } = p.w.flightNamed('VIPER11');
  p.act(tower, 'flight-bind', { hat: 'LC', subjectId: id, trackId: '7' });
  p.act(tower, 'flight-entry', p.w.entry('LC', id, 'HO AP'));
  p.picture.tracks.set('7', contact('7'));
  assert.deepEqual([p.atc.atcDisplay('7', contact('7')).view.kind, p.atc.atcDisplay('7', contact('7')).view.blinkBlock], ['FDB', true]);
  assert.equal(p.atc.atcTargetClick('7'), 'ACCEPT_HANDOFF');
  await tick();
  assert.deepEqual(p.sent.filter(m => m.type === 'flight-answer').map(m => [m.hat, m.answer]), [['AP', 'grant']]);
  assert.equal(p.atc.atcDisplay('7', contact('7')).rel.mine, true);
});

test('a refused point-out is UN at the one who asked', async () => {
  const p = await scope(['LC']);
  const approach = p.w.session('bob', ['AP']);
  const id = p.create(p.me, 'LC', 'VIPER11', airborne);
  p.act(p.me, 'flight-bind', { hat: 'LC', subjectId: id, trackId: '7' });
  p.act(p.me, 'flight-entry', p.w.entry('LC', id, 'PO AP'));
  const suffix = () => p.atc.atcDisplay('7', contact('7')).view.l1Suffix.map(s => s.text);
  assert.equal(suffix().length, 1);
  p.act(approach, 'flight-answer', { hat: 'AP', requestId: p.w.openTo('AP')[0].id, answer: 'unable' });
  assert.deepEqual(suffix(), ['UN']);
});

test('binding: the next click on a target sends it, a refusal is said and the strip still waits, Esc ends it', async () => {
  const p = await scope(['LC']);
  const id = p.create(p.me, 'LC', 'VIPER11', airborne);
  const lone = p.create(p.me, 'LC', 'VIPER12', airborne);
  assert.equal(p.click.bindContact('7'), false, 'no strip waits');
  p.bind.startBinding(id, 'LC');
  p.w.feed.answer = { refusal: { code: 'BAD_ARGS', detail: 'bound to EAGLE1' } };
  assert.equal(p.click.bindContact('7'), true);
  await tick();
  assert.match(p.text(p.line), /VIPER11/);
  assert.deepEqual(p.bind.bindingStrip(), { id, hat: 'LC' });
  p.w.feed.answer = null;
  assert.equal(p.click.bindContact('7'), true);
  await tick();
  assert.deepEqual(p.sent.filter(m => m.type === 'flight-bind').map(m => [m.hat, m.subjectId, m.trackId]), [['LC', id, '7'], ['LC', id, '7']]);
  assert.equal(p.store.flightByTrack('7').id, id);
  assert.equal(p.bind.bindingStrip(), null);
  p.bind.startBinding(lone, 'LC');
  p.docKey('Escape');
  assert.equal(p.bind.bindingStrip(), null);
});

test('a flight under VFR has its mark for the label', async () => {
  const p = await scope(['CD'], { filed: { f1: { route: 'KOZAN DCT ADANA', departure: 'LTAG', destination: 'LTAF', altitude: '18000', eobtReal: null, eobtMission: null } } });
  const id = p.create(p.me, 'CD', 'VIPER11');
  const record = p.store.flightRecord(id);
  const markUnder = (state) => p.facts.contactFacts({ ...record, facts: { ...record.facts, rules: { ...record.facts.rules, state } } }).rulesMark;
  assert.deepEqual(['IFR', 'VFR', 'SVFR'].map(markUnder), ['', 'V', 'V']);
});
