/* The STRIPS header with two fields whose runways have the same names: every chip, popup and heading says its field, and a
   click changes that field alone. The second field is the first one's frame copied under another name. */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { stripsPanel } from './helpers/strips-panel-kit.mjs';

const tick = async () => { for (let i = 0; i < 4; i++) await new Promise(r => setImmediate(r)); };
const other = (x) => JSON.parse(JSON.stringify(x).replaceAll('LTAG', 'LTAN'));

async function twoFields() {
  const p = await stripsPanel(['LC']);
  const snapshot = p.w.wire.snapshotFor(p.me);
  const options = Object.fromEntries(Object.entries(snapshot.options).filter(([id]) => id.startsWith('LTAG')));
  const frame = { ...snapshot, places: [...snapshot.places, ...other(snapshot.places)], options: { ...snapshot.options, ...other(options) } };
  const show = () => p.dispatch(frame);
  show();
  const asked = (placeId) => p.sent.filter(m => m.type === 'flight-suggest' && m.subjectId === placeId).at(-1);
  return { ...p, show, frame, asked,
    chip: (end) => p.all().find(e => e.dataset.runwayEnd === end),
    async words(placeId, ...texts) {
      const q = asked(placeId);
      p.dispatch({ version: 1, type: 'flight-suggestions', clientMutationId: q.clientMutationId, ok: true, hat: q.hat, subjectId: placeId, flightSeq: 1,
        parts: [{ before: '', words: texts.map(text => ({ text, open: false, fact: 'x' })) }] });
      await tick();
    } };
}

test('the chips stand behind their field\'s name', async () => {
  const p = await twoFields();
  const airports = p.all().filter(e => e.className === 'strips-airport');
  assert.deepEqual(airports.map(a => a.children[0].textContent), ['LTAG', 'LTAN']);
  for (const a of airports) for (const chip of a.children.slice(1)) assert.ok(chip.dataset.runwayEnd.startsWith(`${a.children[0].textContent}/`));
  assert.equal(p.chip('LTAN/05').title, 'runway LTAN 05');
});

test('a chip asks for, names and changes its own field', async () => {
  const p = await twoFields();
  p.chip('LTAN/05').fire('click');
  await p.words('LTAN/05', 'HFR');
  await p.words('LTAN/05-23', 'CLSD');
  assert.equal(p.asked('LTAG/05'), undefined);
  assert.match(p.text(p.popup()), /LTAN 05/);
  assert.ok(p.popupButtons().every(t => t.includes('LTAN/05 ')), p.popupButtons().join());
  p.press(p.popupButtons()[0]);
  assert.equal(p.sent.at(-1).type, 'flight-entry');
  assert.ok(p.sent.at(-1).subjectId.startsWith('LTAN/'));
});

test('the answer to an earlier click never replaces the popup of the later one', async () => {
  const p = await twoFields();
  p.chip('LTAG/05').fire('click');
  p.chip('LTAN/05').fire('click');
  await p.words('LTAN/05', 'HFR');
  await p.words('LTAN/05-23', 'CLSD');
  const open = p.popup();
  await p.words('LTAG/05', 'HFR');
  await p.words('LTAG/05-23', 'CLSD');
  assert.equal(p.popup(), open);
});

test('a frame that changes nothing in the header leaves its buttons where they are', async () => {
  const p = await twoFields();
  const chip = p.chip('LTAN/05');
  p.show();
  assert.equal(p.chip('LTAN/05'), chip);
});

test('two groups with the same runway are two headings', async () => {
  const p = await twoFields();
  const { createSectionView } = await p.g.import('panels/flight/section-view.js');
  const list = document.createElement('div');
  const row = (group) => ({ bay: 'LC', name: 'LC', section: 'outbound', group, strips: [] });
  createSectionView(list, {})([row('LTAG/05'), row('LTAN/05')], null, () => false);
  assert.deepEqual(list.children.map(c => c.textContent), ['OUTBOUND LTAG 05', 'OUTBOUND LTAN 05']);
});
