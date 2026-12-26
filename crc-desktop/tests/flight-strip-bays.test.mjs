/* The strips of a controller with several Positions (docs/adr/0198): the sectors of a Facility that combine are one bay, any
   other Position its own; and as which of them FILE and `+` act (agency-pick.js). Over crc-sync's flight wire with the
   shipped Facilities. */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { stripsPanel } from './helpers/strips-panel-kit.mjs';
import { shippedFacility } from './helpers/topology-fixture.mjs';

const tick = async () => { for (let i = 0; i < 4; i++) await new Promise(r => setImmediate(r)); };
const { directory } = shippedFacility();
const SECTORS = directory.positionsOf('ANKARA');
const [LOW, HIGH] = ['LTAA5L', 'LTAA5U'];
const roles = Object.fromEntries(directory.facilityIds().flatMap(f => directory.positionsOf(f)).map(p => [p, directory.roleOf(p)]));

/** The panel of a controller who works these Positions, every one of them a route of every other. */
async function working(hats) {
  const p = await stripsPanel(hats, { answering: true, directory, over: { roles, staffed: () => true, mayCreate: () => true, fieldsOf: () => [],
    facilityOf: (id) => directory.facilityOf(id),
    routes: (from) => hats.filter(to => to !== from).map(to => ({ from, to, flow: 'outbound', frequency: 'contact', released: true, controlAt: 'CHECK_IN' })) } });
  const head = () => p.all().find(e => e.className === 'strips-head');
  return { ...p, head,
    headings: () => p.all().filter(e => e.className === 'strips-section').map(e => e.textContent),
    strips: () => p.all().filter(e => e.dataset.strip),
    again: () => p.dispatch(p.w.wire.snapshotFor(p.me)),
    tune: (id, position, mode) => assert.equal(p.w.store.apply({ source: 'world', subjectId: id, fact: 'frequency', kind: 'send', args: { position, mode } }).ok, true),
    created: () => p.sent.filter(m => m.type === 'flight-create'),
    open() { p.all().find(e => e.className === 'strips-add').fire('click'); },
    async enter(text) { const f = p.popupField(); f.value = text; f.fire('input'); f.fire('keydown', { key: 'Enter' }); await tick(); },
    async narrow(text, key = 'Enter') {
      const f = p.popup().querySelector('.strips-agency').querySelector('.strips-input');
      f.value = text; f.fire('input'); f.fire('keydown', { key }); await tick();
    } };
}

/** A flight held by the upper sector and still on the lower one's frequency, as own-sectors.js leaves it. */
async function goneUp() {
  const p = await working([LOW, HIGH]);
  const id = p.create(p.me, LOW, 'VIPER11', { airborne: true });
  p.tune(id, LOW, 'MONITOR');
  p.again();
  const before = p.strips()[0];
  p.strips()[0].fire('click');
  p.act(p.me, 'flight-entry', p.w.entry(LOW, id, `HO ${HIGH}`));
  assert.equal(p.w.store.world().flights[id].facts.control.values.holder, HIGH);
  return { ...p, id, before };
}

test('sectors that combine are one bay; other Positions and other Facilities have their own', async () => {
  const p = await working([LOW, HIGH]);
  const { baysOf } = await p.g.import('panels/flight/strip-bays.js');
  const names = (hats) => baysOf(hats).map(b => [b.name, b.hats.length]);
  assert.deepEqual(names(['LC', 'AP', LOW, 'NIC', HIGH]), [['LC', 1], ['AP', 1], ['ANKARA', 2], ['NIC', 1]]);
  assert.deepEqual(names([LOW, 'AP']), [[LOW, 1], ['AP', 1]], 'one sector alone keeps its name');
  assert.deepEqual(names(['NIC', 'DAM']), [['NIC', 1], ['DAM', 1]], 'two Centers are two Facilities');
});

test('several sectors draw their sections once, unnamed when it is the only bay; the header counts many', async () => {
  const two = await working([LOW, HIGH]);
  assert.deepEqual(two.headings(), ['INBOUND', 'OUTBOUND', 'TRANSIT']);
  assert.equal(two.head().querySelector('.strips-hats').textContent, `${LOW} ${HIGH}`);
  const all = await working(SECTORS);
  assert.deepEqual(all.headings(), ['INBOUND', 'OUTBOUND', 'TRANSIT']);
  assert.equal(all.head().querySelector('.strips-hats').textContent, `ANKARA (${SECTORS.length})`);
  const mixed = await working(['AP', LOW, HIGH]);
  assert.deepEqual(mixed.headings().filter(t => t.startsWith('ANKARA')), ['ANKARA INBOUND', 'ANKARA OUTBOUND', 'ANKARA TRANSIT']);
  assert.ok(mixed.headings().some(t => t.startsWith('AP ')));
});

test('a flight that went to the next own sector keeps its one strip, selected, and is worked as the new one', async () => {
  const p = await goneUp();
  assert.equal(p.strips().length, 1);
  assert.equal(p.strips()[0].dataset.strip, p.before.dataset.strip);
  assert.equal(p.strips()[0].dataset.selected, 'true');
  assert.deepEqual(p.selection.selectedStrip(), { id: p.id, hat: HIGH });
  assert.ok(!p.text(p.strips()[0]).includes(HIGH), 'the sector is no mark on a normal strip');
  assert.equal(p.strips()[0].querySelector('.strip-tab').title, `${HIGH}, on the frequency of ${LOW}`);
  p.type('240');
  p.key('Enter'); await tick();
  assert.equal(p.sent.filter(m => m.type === 'flight-entry').at(-1).hat, HIGH);
});

test('sent to one own sector and held by another: CI is there, and is the called one\'s', async () => {
  const p = await goneUp();
  p.tune(p.id, LOW, 'CONTACT');
  p.again();
  const button = p.strips()[0].querySelector('.strip-checkin');
  assert.ok(button);
  assert.ok(!p.text(p.strips()[0]).includes(`→ ${LOW}`));
  button.fire('click'); await tick();
  const entry = p.sent.filter(m => m.type === 'flight-entry').at(-1);
  assert.deepEqual([entry.hat, entry.text], [LOW, 'CI']);
});

test('the sector is on the strip while somebody asks for it', async () => {
  const p = await goneUp();
  (await p.g.import('panels/efsp/efsp-state.js')).applyEfspSnapshot({ self: { controllerId: 'alice' } });
  const { setPositionAsks } = await p.g.import('panels/sign-on/asks-state.js');
  const { markEfspChanged } = await p.g.import('panels/efsp/efsp-change-bus.js');
  setPositionAsks([{ id: 'a1', facilityId: 'ANKARA', from: 'bob', to: 'alice', positions: [HIGH], along: [] }]);
  markEfspChanged('asks');
  assert.ok(p.text(p.strips()[0].querySelector('.strip-tab')).includes(HIGH));
});

test('with many sectors the Position is typed; Enter takes the only one left, never one of several', async () => {
  const p = await working(SECTORS);
  p.open();
  assert.ok(p.popupButtons().includes('Add'), 'nothing is taken for the controller');
  await p.enter('DUKE1');
  assert.equal(p.created().length, 0);
  assert.match(p.text(p.popup()), /which Position/);
  await p.narrow('LTAA1');
  assert.ok(p.popupButtons().includes('Add'), 'several left: none taken');
  assert.ok(!p.popupButtons().includes('LTAA5U'));
  await p.narrow('12u');
  assert.ok(p.popupButtons().includes('Add as LTAA12U'));
  assert.ok(p.popupButtons().includes('LTAA5U'), 'the whole list again');
  await p.enter('DUKE1');
  assert.deepEqual([p.created().at(-1).hat, p.created().at(-1).airborne], ['LTAA12U', true]);
  p.selection.clearSelection();
  p.open();
  assert.ok(p.popupButtons().includes('Add as LTAA12U'), 'the controller\'s own last pick, named on the button');
});

test('the Positions stand in their Facility\'s order, and one alone is not asked', async () => {
  const p = await working(['LTAA10L', 'LTAA1L', 'LTAA2L']);
  p.open();
  assert.deepEqual(p.popupButtons().slice(0, 3), ['LTAA1L', 'LTAA2L', 'LTAA10L']);
  const one = await working([LOW]);
  one.open();
  assert.ok(!one.popupButtons().includes(LOW) && one.popupButtons().includes('Add'));
});

test('FILE asks as which with several that may file', async () => {
  const p = await working([LOW, HIGH]);
  const { setFacilityTopology, facilityTopology } = await p.g.import('panels/efsp/facility-topology.js');
  setFacilityTopology(facilityTopology().map(f => ({ ...f, combinesWith: f.combines, positions: f.positions.map(x => ({ ...x, mayFile: true })) })));
  p.dispatch({ version: 1, type: 'efsp-stereo-delta', stereoRoutes: [{ name: 'KEMER1', route: 'DCT KEMER', departure: 'LTAG', destination: 'LTAG', altitude: { unit: 'F', value: '220' } }] });
  p.again();
  const filed = () => p.sent.filter(m => m.type === 'efsp-plan-file');
  p.all().find(e => e.className === 'strips-file').fire('click');
  p.press('KEMER1');
  await p.enter('VIPER11 F16');
  assert.equal(filed().length, 0);
  p.press(HIGH);
  assert.ok(p.popupButtons().includes(`File as ${HIGH}`));
  await p.enter('VIPER11 F16');
  assert.equal(filed().at(-1).actingPositionId, HIGH);
});
