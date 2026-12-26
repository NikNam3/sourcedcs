/* Many Positions of one combination are one row in the RADIO panel (app/public/js/radio/fold-rows.js): it opens to the single
 * radios, which are all tuned and linked as before. The Facilities are the shipped files'. */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { foldRows } from '../app/public/js/radio/fold-rows.js';
import { buildFoldRow, paintFoldHeard } from '../app/public/js/radio/fold-row.js';
import { noRowNotes, panelSections } from '../app/public/js/radio/radio-panel-model.js';
import { buildRadioSet } from '../app/public/js/radio/radio-set.js';
import { AUTO_GROUP_ID } from '../app/public/js/radio/link-groups.js';
import { shippedFacility } from './helpers/topology-fixture.mjs';
import domStub from './helpers/dom-stub.js';

const { directory } = shippedFacility();
const at = (facilityId, ids = directory.positionsOf(facilityId), observer = false) => ids.map(positionId => ({ facilityId, positionId, observer }));
const rowsOf = (staffed) => staffed.map((s, i) => ({ facilityId: s.facilityId, key: `X/${s.positionId}`, owner: 'X', service: s.positionId, mhz: 118 + i * 0.025, positions: [s.positionId], state: 'OK' }));
const FACILITIES = ['INCIRLIK', 'ANKARA'];
const foldOf = (positionId) => { const id = FACILITIES.find(f => directory.positionsOf(f).includes(positionId)); return id ? { id, label: id } : null; };
const panel = (staffed) => {
  const set = buildRadioSet({ staffed, rows: rowsOf(staffed) });
  return { set, sections: panelSections(set).map(s => foldRows(s.radios, foldOf)) };
};

test('every Facility is one row that opens; all its radios stay tuned and in the POSITIONS group', () => {
  const { set, sections } = panel([...at('INCIRLIK', ['GC', 'LC']), ...at('ANKARA')]);
  assert.equal(set.groups.find(g => g.id === AUTO_GROUP_ID).radioIds.length, 50);
  const [positions, unlinked] = sections;
  assert.deepEqual(positions.map(r => r.fold?.label ?? r.radio.positionId), ['INCIRLIK', 'ANKARA']);
  assert.deepEqual(positions.map(r => r.radios.length), [2, 48]);
  assert.deepEqual(positions.map(r => r.positions), [2, 48]);
  assert.ok(unlinked.every(r => r.radio), 'the guards keep their rows');
});

test('one sector Position alone, with UHF and VHF, looks as before', () => {
  const staffed = at('ANKARA', ['LTAA15L']);
  const rows = [380.25, 119.425].map((mhz, i) => ({ facilityId: 'ANKARA', key: `X/${i}`, owner: 'X', service: 'CTR', mhz, positions: ['LTAA15L'], state: 'OK' }));
  const [section] = panelSections(buildRadioSet({ staffed, rows }));
  assert.deepEqual(foldRows(section.radios, foldOf).map(r => r.radio?.id), ['POSITION:LTAA15L:UHF', 'POSITION:LTAA15L:VHF']);
});

test('Positions without a frequency are one line, however many there are', () => {
  assert.deepEqual(noRowNotes(at('ANKARA', ['LTAA14L', 'LTAA14U'])), ['LTAA14L LTAA14U: no frequency (FREQUENCIES panel)']);
  assert.deepEqual(noRowNotes([]), []);
});

const radio = (positionId, mhz, more = {}) => ({ id: `POSITION:${positionId}:VHF`, kind: 'POSITION', positionId, band: 'VHF', mhz, label: positionId, groupId: null, conflict: null, receiveOnly: false, ...more });
const foldRow = (radios, ctx) => {
  document.createElement = domStub.makeElement;
  return buildFoldRow({ fold: { id: 'F', label: 'F' }, radios, positions: radios.length }, { open: false, muted: 0, targetId: null, onToggle() {}, ...ctx });
};
const textOf = (row, c) => row.querySelector(`.${c}`)?.textContent;
const notesOf = (row) => domStub.descendants(row).filter(n => String(n.className).includes('radio-note')).map(n => n.textContent);

test('a closed fold says which unlinked radio PTT keys; a linked one is on its group\'s header, an open fold shows its own rows', () => {
  const radios = [radio('A', 120), radio('B', 121)];
  assert.equal(textOf(foldRow(radios, { targetId: radios[1].id }), 'radio-fold-target'), '● B');
  assert.equal(textOf(foldRow(radios, { targetId: 'MANUAL:m1' }), 'radio-fold-target'), '');
  assert.equal(textOf(foldRow(radios.map(r => ({ ...r, groupId: 'G1' })), { targetId: radios[1].id }), 'radio-fold-target'), '');
  assert.equal(textOf(foldRow(radios, { targetId: radios[1].id, open: true }), 'radio-fold-target'), '');
});

test('a closed fold names every radio received; muted, receive-only and refused radios are said on it', () => {
  const radios = [radio('A', 120), radio('B', 121, { receiveOnly: true }), radio('C', 122, { conflict: 'frequency already in group A' })];
  const row = foldRow(radios, { muted: 1 });
  paintFoldHeard(row, radios.slice(0, 2));
  assert.equal(textOf(row, 'radio-fold-heard'), 'A 120.000, B 121.000');
  paintFoldHeard(row, []);
  assert.equal(textOf(row, 'radio-fold-heard'), '');
  assert.deepEqual(notesOf(row), ['1 MUTED', '1 RX ONLY (Observer)', 'frequency already in group A']);
});
