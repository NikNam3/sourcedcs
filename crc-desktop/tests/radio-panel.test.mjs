// The RADIO 2 panel's wiring (app/public/js/radio/radio-panel.js) against the shared DOM stub and the stub engine: the
// rows follow the signed-on Positions and the frequency table, clicks reach the prefs, and PTT keys the group.
// Wiring only: nothing here is about layout. Position and Facility ids are test fixtures.
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { noteCoveragePositions, noteEfspPositionsAck } from '../app/public/js/panels/efsp/efsp-ws.js';
import { replaceFrequencyRows } from '../app/public/js/panels/efsp/frequency-state.js';
import { markEfspChanged } from '../app/public/js/panels/efsp/efsp-change-bus.js';
import { setFacilityTopology } from '../app/public/js/panels/efsp/facility-topology.js';
import { initRadioPanel } from '../app/public/js/radio/radio-panel.js';
import { getRadioPrefs, updateRadioPrefs, withPttTarget } from '../app/public/js/radio/radio-prefs.js';
import * as fakeEngine from './helpers/fake-radio-engine.mjs';
const { _stubInspect, _stubReceive, _stubSrsClients } = fakeEngine;
import { settings } from '../app/public/js/settings.js';

const require = createRequire(import.meta.url);
const { makeElement, descendants } = require('./helpers/dom-stub.js');

const root = makeElement('div');
const all = () => descendants(root);
const byClass = (c) => all().filter(n => String(n.className).split(/\s+/).includes(c));
const rowOf = (id) => byClass('radio-row').find(r => r.dataset.radioId === id);
const fire = (node, type, extra = {}) => { for (const fn of node._listeners[type] || []) fn({ preventDefault() {}, stopPropagation() {}, ...extra }); };
const within = (node, c) => descendants(node).find(n => String(n.className).split(/\s+/).includes(c));
const sectionNames = () => byClass('radio-group-name').map(n => n.textContent);

function setup() {
  document.getElementById = (id) => (id === 'radio-panel' ? root : null);
  // The shared stub has no querySelectorAll and a no-op classList.toggle; the panel uses both.
  const element = (tag) => {
    const e = makeElement(tag);
    e.querySelectorAll = (sel) => descendants(e).filter(n => String(n.className).split(/\s+/).includes(sel.slice(1)));
    e.classList.toggle = function (c, on) { if (on === undefined ? !this._set.has(c) : on) this._set.add(c); else this._set.delete(c); };
    return e;
  };
  document.createElement = element;
  document.createDocumentFragment = () => element('#fragment');
  root.querySelectorAll = (sel) => (sel === '.radio-row' ? byClass('radio-row') : []);
  globalThis.queueMicrotask = globalThis.queueMicrotask || ((fn) => Promise.resolve().then(fn));
  replaceFrequencyRows([
    { facilityId: 'FAC1', kind: 'SERVICE', key: 'OWN/TWR', owner: 'OWN', service: 'TWR', mhz: 275.8, positions: ['P1'], state: 'OK' },
    { facilityId: 'FAC1', kind: 'SERVICE', key: 'OWN/TWR-VHF', owner: 'OWN', service: 'TWR-VHF', mhz: 122.1, positions: ['P1'], state: 'OK' },
  ]);
  initRadioPanel({ engine: fakeEngine });
}

test('the panel: guards only, then a sign-on brings the Position radios into the automatic group', () => {
  setup();
  // The intercom is there from the start (docs/adr/0166 §2), unlinked, receiving.
  assert.deepEqual(byClass('radio-row').map(r => r.dataset.radioId), ['GUARD:UHF', 'GUARD:VHF', 'INTERCOM']);
  assert.deepEqual(sectionNames(), ['POSITIONS', 'UNLINKED']);
  noteEfspPositionsAck({ facilityId: 'FAC1', signedOn: ['P1', 'P9'] });
  markEfspChanged('positions');
  assert.deepEqual(byClass('radio-row').map(r => r.dataset.radioId), ['POSITION:P1:UHF', 'POSITION:P1:VHF', 'GUARD:UHF', 'GUARD:VHF', 'INTERCOM']);
  assert.deepEqual(_stubInspect().radios.map(r => r.id), ['POSITION:P1:UHF', 'POSITION:P1:VHF', 'GUARD:UHF', 'GUARD:VHF', 'INTERCOM']);
  assert.ok(byClass('radio-panel-note').some(n => n.textContent === 'P9: no frequency (FREQUENCIES panel)'));
});

test('PTT keys the selected radio\'s whole group on the stub engine; the button lights', () => {
  const ptt = byClass('radio-ptt')[0];
  assert.equal(ptt.textContent, 'PTT POSITIONS');
  fire(ptt, 'mousedown');
  assert.deepEqual(_stubInspect().txRadioIds, ['POSITION:P1:UHF', 'POSITION:P1:VHF']);
  fire(ptt, 'mouseup');
  assert.deepEqual(_stubInspect().txRadioIds, []);
});

test('a group: create, move a radio in through its link menu, delete (it becomes unlinked)', () => {
  fire(within(byClass('radio-group-create')[0], 'radio-small-btn'), 'click');
  assert.deepEqual(getRadioPrefs().groups, [{ id: 'G1', name: 'A' }]);
  assert.equal(settings.radio.groups.length, 1); // persisted through settings.js's one radio object
  const link = within(rowOf('GUARD:VHF'), 'radio-link');
  link.value = 'G1';
  fire(link, 'change');
  assert.equal(_stubInspect().radios.find(r => r.id === 'GUARD:VHF').groupId, 'G1');
  assert.deepEqual(sectionNames(), ['POSITIONS', 'A', 'UNLINKED']);
  const del = byClass('radio-small-btn').find(b => b.textContent === 'DELETE');
  fire(del, 'click');
  assert.equal(_stubInspect().radios.find(r => r.id === 'GUARD:VHF').groupId, null);
  assert.equal(getRadioPrefs().membership['GUARD:VHF'], null);
});

test('a manual radio: a refused frequency is said, a good one is added, then removed', () => {
  fire(byClass('radio-small-btn').find(b => b.textContent === '+ RADIO'), 'click');
  const form = byClass('radio-manual-form')[0];
  const [label, freq] = descendants(form).filter(n => n.tagName === 'input');
  freq.value = '275.81';
  fire(byClass('radio-small-btn').find(b => b.textContent === 'ADD'), 'click');
  assert.ok(byClass('radio-conflict').some(n => /25 kHz grid/.test(n.textContent)));
  label.value = 'tac';
  const freq2 = descendants(byClass('radio-manual-form')[0]).filter(n => n.tagName === 'input')[1];
  freq2.value = '251.0';
  const label2 = descendants(byClass('radio-manual-form')[0]).filter(n => n.tagName === 'input')[0];
  label2.value = 'tac';
  fire(byClass('radio-small-btn').find(b => b.textContent === 'ADD'), 'click');
  assert.deepEqual(getRadioPrefs().manual, [{ id: 'm1', mhz: 251, modulation: 'AM', label: 'TAC' }]);
  assert.ok(rowOf('MANUAL:m1'));
  fire(within(rowOf('MANUAL:m1'), 'radio-remove'), 'click');
  assert.equal(rowOf('MANUAL:m1'), undefined);
});

test('volume and mute are kept per radio identity and reach the engine', () => {
  const row = rowOf('POSITION:P1:UHF');
  const vol = within(row, 'radio-vol');
  vol.value = '2.5';
  fire(vol, 'input');
  assert.equal(_stubInspect().audio['POSITION:P1:UHF'].volume, 2.5);
  fire(vol, 'change');
  assert.equal(getRadioPrefs().audio['POSITION:P1:UHF'].volume, 2.5);
  fire(within(rowOf('POSITION:P1:UHF'), 'radio-mute'), 'click');
  assert.equal(getRadioPrefs().audio['POSITION:P1:UHF'].muted, true);
  assert.equal(within(rowOf('POSITION:P1:UHF'), 'radio-mute').textContent, 'MUTED');
});

test('RX lights from the engine state; the engine line says the stub is not joined, as a problem', () => {
  _stubReceive(['GUARD:UHF']);
  assert.ok(byClass('radio-engine-line')[0].textContent.includes('stub'));
  assert.ok(byClass('radio-engine-line')[0].classList.contains('radio-problem'));
  assert.equal(rowOf('GUARD:UHF').classList.contains('radio-row-rx'), true);
  assert.equal(rowOf('GUARD:VHF').classList.contains('radio-row-rx'), false);
  _stubReceive([]);
  assert.equal(rowOf('GUARD:UHF').classList.contains('radio-row-rx'), false);
});

test('an Observer\'s Position radios are receive-only: unlinked, the link menu off, PTT never keys them', () => {
  noteCoveragePositions([{ facilityId: 'FAC1', positionId: 'P1', isPrimary: false }]);
  const r = _stubInspect().radios.find(x => x.id === 'POSITION:P1:UHF');
  assert.equal(r.receiveOnly, true);
  assert.equal(r.groupId, null);
  assert.equal(within(rowOf('POSITION:P1:UHF'), 'radio-link').disabled, true);
  assert.ok(descendants(rowOf('POSITION:P1:UHF')).some(n => n.textContent === 'RX ONLY (Observer)'));
  const ptt = byClass('radio-ptt')[0];
  assert.notEqual(ptt.textContent, 'PTT POSITIONS'); // the target fell back off the receive-only radio
  fire(ptt, 'mousedown');
  assert.ok(!_stubInspect().txRadioIds.includes('POSITION:P1:UHF'));
  fire(ptt, 'mouseup');
});

test('the intercom: on by default; removed, + INTERCOM adds it back unlinked with no link menu, its unit is picked from the SRS clients, then removed', () => {
  assert.equal(byClass('radio-small-btn').find(b => b.textContent === '+ INTERCOM'), undefined); // already there
  fire(within(rowOf('INTERCOM'), 'radio-remove'), 'click');
  assert.equal(rowOf('INTERCOM'), undefined);
  assert.equal(getRadioPrefs().intercom, false); // removed stays removed
  fire(byClass('radio-small-btn').find(b => b.textContent === '+ INTERCOM'), 'click');
  const row = rowOf('INTERCOM');
  assert.ok(row);
  assert.equal(within(row, 'radio-link').className.includes('radio-intercom-unit'), true); // the unit picker, not a link menu
  assert.equal(_stubInspect().radios.find(r => r.id === 'INTERCOM').groupId, null);
  assert.equal(byClass('radio-small-btn').find(b => b.textContent === '+ INTERCOM'), undefined); // one at most
  _stubSrsClients([{ name: 'Viper 1-1', unitId: 42 }]);
  const sel = within(rowOf('INTERCOM'), 'radio-intercom-unit');
  assert.ok(descendants(sel).some(o => o.textContent === 'Viper 1-1 (ID 42)'));
  sel.value = '42';
  fire(sel, 'change');
  assert.deepEqual(getRadioPrefs().intercom, { unitId: 42 });
  assert.equal(_stubInspect().intercomUnit, 42);
  fire(within(rowOf('INTERCOM'), 'radio-remove'), 'click');
  assert.equal(rowOf('INTERCOM'), undefined);
  assert.equal(_stubInspect().intercomUnit, null);
});

test('two sectors fold into one row; a click opens it, reception lights it', () => {
  setFacilityTopology([{ facilityId: 'ACC', combinesWith: { A1: ['A2'], A2: ['A1'] }, positions: ['A1', 'A2'].map(positionId => ({ positionId, role: 'CTR' })) }]);
  replaceFrequencyRows(['A1', 'A2'].map((p, i) => ({ facilityId: 'ACC', kind: 'SERVICE', key: `ACC/${p}`, owner: 'ACC', service: p, mhz: 130 + i, positions: [p], state: 'OK' })));
  noteEfspPositionsAck({ facilityId: 'ACC', signedOn: ['A1', 'A2'] });
  markEfspChanged('positions');
  assert.equal(rowOf('POSITION:A1:VHF'), undefined);
  const fold = byClass('radio-fold')[0];
  assert.match(within(fold, 'radio-label').textContent, /ACC.*2/);
  assert.ok(_stubInspect().radios.some(r => r.id === 'POSITION:A1:VHF'), 'tuned');
  _stubReceive(['POSITION:A2:VHF']);
  assert.equal(byClass('radio-fold')[0].classList.contains('radio-row-rx'), true);
  _stubReceive([]);
  fire(within(byClass('radio-fold')[0], 'radio-fold-toggle'), 'click');
  assert.ok(rowOf('POSITION:A1:VHF') && rowOf('POSITION:A2:VHF'));
  fire(within(byClass('radio-fold')[0], 'radio-fold-toggle'), 'click');
  assert.equal(rowOf('POSITION:A1:VHF'), undefined);
});

test('an airport\'s radios fold too, each Facility on its own row; a closed row names who is received, and PTT keys the same radios', () => {
  const fac = (facilityId, displayOrder, ids) => ({ facilityId, displayOrder, positions: ids.map(positionId => ({ positionId, role: 'X' })) });
  setFacilityTopology([fac('FAC2', 1, ['B1', 'B9']), fac('ACC', 2, ['A1', 'A2'])]);
  const row = (facilityId, p, mhz) => ({ facilityId, kind: 'SERVICE', key: `${facilityId}/${p}`, owner: facilityId, service: p, mhz, positions: [p], state: 'OK' });
  replaceFrequencyRows([row('FAC2', 'B1', 275.8), row('FAC2', 'B9', 122.1), row('ACC', 'A1', 130), row('ACC', 'A2', 131)]);
  noteEfspPositionsAck({ facilityId: 'FAC2', signedOn: ['B1', 'B9'] });
  markEfspChanged('positions');
  const folds = () => byClass('radio-fold');
  const foldOf = (facility) => folds().find(f => within(f, 'radio-label').textContent.startsWith(`${facility} `));
  assert.deepEqual(folds().map(f => within(f, 'radio-label').textContent), ['FAC2 · 2', 'ACC · 2']);
  assert.equal(rowOf('POSITION:B9:VHF'), undefined, 'closed to begin with');

  _stubReceive(['POSITION:B9:VHF']);
  assert.equal(within(foldOf('FAC2'), 'radio-fold-heard').textContent, 'B9 122.100');
  assert.equal(foldOf('FAC2').classList.contains('radio-row-rx'), true);
  assert.equal(within(foldOf('ACC'), 'radio-fold-heard').textContent, '');
  assert.equal(foldOf('ACC').classList.contains('radio-row-rx'), false);
  _stubReceive([]);
  assert.equal(within(foldOf('FAC2'), 'radio-fold-heard').textContent, '');

  const keyed = () => { fire(byClass('radio-ptt')[0], 'mousedown'); const ids = _stubInspect().txRadioIds; fire(byClass('radio-ptt')[0], 'mouseup'); return ids; };
  updateRadioPrefs(p => withPttTarget(p, 'POSITION:B9:VHF'));
  const closed = keyed();
  assert.ok(closed.includes('POSITION:B9:VHF'));
  fire(within(foldOf('FAC2'), 'radio-fold-toggle'), 'click');
  assert.ok(rowOf('POSITION:B9:VHF'), 'open');
  assert.equal(rowOf('POSITION:A1:VHF'), undefined, 'the other Facility stays closed');
  assert.deepEqual(keyed(), closed);
  fire(within(foldOf('FAC2'), 'radio-fold-toggle'), 'click');
});

test('a Position covered from one held here has its radios too, until somebody signs on there; an Observer covers nothing', async () => {
  const { setCoveredAt, setObserverKeys } = await import('../app/public/js/panels/efsp/signed-on-state.js');
  const { readRadioInputs } = await import('../app/public/js/radio/radio-inputs.js');
  replaceFrequencyRows([{ facilityId: 'FAC1', kind: 'SERVICE', key: 'OWN/TWR', owner: 'OWN', service: 'TWR', mhz: 275.8, positions: ['P1'], state: 'OK' }]);
  const covered = () => readRadioInputs().staffed.filter(s => s.covered).map(s => s.positionId);
  noteEfspPositionsAck({ facilityId: 'FAC1', signedOn: ['P9'] });
  setCoveredAt('FAC1', [{ positionId: 'P1', coveredBy: 'P9' }, { positionId: 'P9', coveredBy: null }, { positionId: 'P7', coveredBy: 'P8' }]);
  markEfspChanged('positions');
  assert.deepEqual(covered(), ['P1']);
  assert.ok(rowOf('POSITION:P1:UHF'));
  setObserverKeys(new Set(['FAC1/P9']));
  assert.deepEqual(covered(), []);
  setObserverKeys(new Set());
  setCoveredAt('FAC1', [{ positionId: 'P1', coveredBy: null }]);
  markEfspChanged('positions');
  assert.deepEqual(covered(), []);
  assert.equal(rowOf('POSITION:P1:UHF'), undefined);
});
