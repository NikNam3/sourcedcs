/* Many Positions of one combination are one row in the RADIO panel (app/public/js/radio/fold-rows.js): it opens to the single
 * radios, which are all tuned and linked as before. The Facilities are the shipped files'. */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { foldRows } from '../app/public/js/radio/fold-rows.js';
import { noRowNotes, panelSections } from '../app/public/js/radio/radio-panel-model.js';
import { buildRadioSet } from '../app/public/js/radio/radio-set.js';
import { AUTO_GROUP_ID } from '../app/public/js/radio/link-groups.js';
import { shippedFacility } from './helpers/topology-fixture.mjs';

const { directory } = shippedFacility();
const at = (facilityId, ids = directory.positionsOf(facilityId), observer = false) => ids.map(positionId => ({ facilityId, positionId, observer }));
const rowsOf = (staffed) => staffed.map((s, i) => ({ facilityId: s.facilityId, key: `X/${s.positionId}`, owner: 'X', service: s.positionId, mhz: 118 + i * 0.025, positions: [s.positionId], state: 'OK' }));
const foldOf = (positionId) => (directory.positionsOf('ANKARA').includes(positionId) ? { id: 'ANKARA', label: 'ANKARA' } : null);
const panel = (staffed) => {
  const set = buildRadioSet({ staffed, rows: rowsOf(staffed) });
  return { set, sections: panelSections(set).map(s => foldRows(s.radios, foldOf)) };
};

test('every sector Position is one row that opens; all stay tuned and in the POSITIONS group; an airport keeps its own rows', () => {
  const { set, sections } = panel([...at('INCIRLIK', ['GC', 'LC']), ...at('ANKARA')]);
  assert.equal(set.groups.find(g => g.id === AUTO_GROUP_ID).radioIds.length, 50);
  const [positions, unlinked] = sections;
  assert.deepEqual(positions.map(r => r.fold?.label ?? r.radio.positionId), ['GC', 'LC', 'ANKARA']);
  assert.equal(positions[2].radios.length, 48);
  assert.equal(positions[2].positions, 48);
  assert.ok(unlinked.every(r => r.radio), 'the guards keep their rows');
});

test('one sector Position alone, with UHF and VHF, looks as before', () => {
  const staffed = at('ANKARA', ['S15L']);
  const rows = [380.25, 119.425].map((mhz, i) => ({ facilityId: 'ANKARA', key: `X/${i}`, owner: 'X', service: 'CTR', mhz, positions: ['S15L'], state: 'OK' }));
  const [section] = panelSections(buildRadioSet({ staffed, rows }));
  assert.deepEqual(foldRows(section.radios, foldOf).map(r => r.radio?.id), ['POSITION:S15L:UHF', 'POSITION:S15L:VHF']);
});

test('Positions without a frequency are one line, however many there are', () => {
  assert.deepEqual(noRowNotes(at('ANKARA', ['S14L', 'S14U'])), ['S14L S14U: no frequency (FREQUENCIES panel)']);
  assert.deepEqual(noRowNotes([]), []);
});
