/* The PAR panel redraws twice a second and on every `par-picture` frame. What a controller presses must be the same
 * element from the press to the release, or the click is lost: the header is rebuilt only when it says something new
 * (panels/par/par-header.js), and the readout keeps its callsign button (par-readout.js). */
import './helpers/client-env.mjs';
import { createRequire } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { parEditedApproach, renderHeader } from '../app/public/js/panels/par/par-header.js';
import { renderReadout } from '../app/public/js/panels/par/par-readout.js';

const { makeElement, descendants } = createRequire(import.meta.url)('./helpers/dom-stub.js');
document.createTextNode ??= (text) => Object.assign(makeElement('#text'), { textContent: text });

const EDITOR = { hat: 'P', reason: '' };
const model = ({ gpa = 3, set = false, flights = [{ flightId: 'f1' }, { flightId: 'f2' }], editor = EDITOR } = {}) => {
  const approach = {
    id: 'LTAG/05', field: 'LTAG', inUse: null, courseMagneticDeg: 48, daFt: 438, flights, others: [],
    values: [{ key: 'gpaDeg', word: 'GPA', clearWord: 'X GPA', value: gpa, default: 3, set }],
  };
  return { approaches: [approach], approach, flight: flights[0], nameOf: (id) => ({ f1: 'VIPER11', f2: 'VIPER12' })[id], editor };
};
const handlers = (over = {}) => ({ pickApproach() {}, pickFlight() {}, send: async () => ({ ok: true }), refusalText: () => '', redraw() {}, ...over });
const valueOf = (root) => descendants(root).find(n => n.dataset.parValue === 'gpaDeg');
const chips = (root) => descendants(root).filter(n => n.tagName === 'button');

test('a redraw that says nothing new keeps the header\'s values and chips', () => {
  const root = makeElement('div');
  renderHeader(root, model(), handlers());
  const [value, buttons] = [valueOf(root), chips(root)];
  renderHeader(root, model(), handlers());
  assert.ok(valueOf(root) === value); // not assert.equal: printing two trees of the stub never ends
  assert.deepEqual(chips(root).map((b, i) => b === buttons[i]), [true, true]);
  const pick = descendants(root).find(n => n.tagName === 'select');
  renderHeader(root, model({ gpa: 3.2 }), handlers());
  assert.ok(descendants(root).find(n => n.tagName === 'select') === pick, 'new values leave an open dropdown alone');
});

test('the header shows a new value, a new flight and a hat that may no longer write', () => {
  const root = makeElement('div');
  renderHeader(root, model(), handlers());
  renderHeader(root, model({ gpa: 3.1, set: true }), handlers());
  assert.equal(valueOf(root).textContent, '3.10');
  renderHeader(root, model({ flights: [{ flightId: 'f1' }] }), handlers());
  assert.equal(chips(root).length, 0);
  renderHeader(root, model({ editor: { hat: null, reason: 'no PAR' } }), handlers());
  assert.equal(valueOf(root).title, 'no PAR');
});

test('a click opens the field, and Esc brings the same value back', () => {
  const root = makeElement('div');
  const draw = () => renderHeader(root, model(), handlers({ redraw: draw }));
  draw();
  valueOf(root).fire('click');
  const input = descendants(root).find(n => n.dataset.parInput === 'gpaDeg');
  assert.ok(input);
  assert.equal(parEditedApproach(root), 'LTAG/05');
  assert.equal(parEditedApproach(makeElement('div')), null, 'typed in this panel only');
  input.fire('keydown', { key: 'Escape' });
  assert.equal(parEditedApproach(root), null);
  assert.equal(valueOf(root).textContent, '3.00');
});

test('a field open for an approach that went is closed: nothing is typed for one field under the scopes of another', () => {
  const root = makeElement('div');
  const draw = () => renderHeader(root, model(), handlers({ redraw: draw }));
  draw();
  valueOf(root).fire('click');
  const other = model();
  other.approach.id = 'LTAN/19';
  renderHeader(root, other, handlers());
  assert.equal(parEditedApproach(root), null);
  assert.ok(!descendants(root).some(n => n.dataset.parInput));
});

const readout = (callsign, range) => ({ callsign, type: 'F16', beacon: '4321', gs: '140', vs: '-700', range, el: '0.1°', elSev: '', az: '0.0°', azSev: '', alt: '1900', noPlot: '' });
const HEADINGS = { needed: '049', current: '050', title: '' };
const callsignOf = (root) => descendants(root).find(n => n.dataset.par === 'callsign');

test('the readout keeps its callsign button while the numbers move, and a click is the flight shown now', () => {
  const root = makeElement('div');
  const picked = [];
  renderReadout(root, readout('VIPER11', '5.0'), HEADINGS, () => picked.push('f1'));
  const button = callsignOf(root);
  const size = descendants(root).length;
  renderReadout(root, readout('VIPER12', '4.9'), HEADINGS, () => picked.push('f2'));
  assert.ok(callsignOf(root) === button);
  assert.equal(button.textContent, 'VIPER12');
  assert.equal(descendants(root).find(n => n.dataset.par === 'range').textContent, '4.9');
  assert.equal(descendants(root).length, size); // the old numbers are gone
  button.fire('click');
  assert.deepEqual(picked, ['f2']);
});
