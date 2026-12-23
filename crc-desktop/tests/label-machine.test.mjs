/* The pointer on a label of the map (docs/adr/0203): each way through the machine, and that nothing else moves it. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { DRAG_PX, IDLE, LABEL_STATES, litField, step } from '../app/public/js/maps/label-machine.js';

const run = (...events) => events.reduce((s, [type, detail]) => step(s, type, detail), IDLE);
const on = (field = null, id = '7') => ['point', { id, field }];
const down = (field = null, id = '7') => ['press', { id, field }];

test('the pointer opens a label and leaves it, and the same place twice is no change', () => {
  assert.deepEqual(run(on('speed')), { at: 'HOVER', id: '7', field: 'speed', dragged: false });
  assert.equal(run(on(), ['point', {}]), IDLE);
  const s = run(on('speed'));
  assert.equal(step(s, 'point', { id: '7', field: 'speed' }), s);
});

test('a press that hardly moves is a click; one that moves drags the label, and no click follows', () => {
  const still = run(on(), down(), ['travel', { px: DRAG_PX - 1 }], ['release']);
  assert.deepEqual([still.at, still.dragged], ['HOVER', false]);
  assert.equal(run(down(), ['travel', { px: DRAG_PX }]).at, 'MOVING');
  assert.equal(run(down(), ['travel', { px: DRAG_PX }], ['travel', { px: 1 }]).at, 'MOVING', 'back where it began it is still a drag');
  const dragged = run(down(), ['travel', { px: 20 }], ['release']);
  assert.deepEqual([dragged.at, dragged.dragged], ['HOVER', true]);
  assert.equal(step(dragged, 'press', { id: '7' }).dragged, false, 'the next press starts clean');
});

test('the heading is drawn, any other value moves the label; Esc gives the heading up', () => {
  assert.equal(run(down('heading'), ['travel', { px: 9 }]).at, 'TURNING');
  assert.equal(run(down('speed'), ['travel', { px: 9 }]).at, 'MOVING');
  assert.equal(run(down('heading'), ['travel', { px: 9 }], ['cancel']), IDLE);
  assert.equal(run(down('heading'), ['travel', { px: 9 }], ['cancel'], ['release']), IDLE, 'and its release does nothing');
});

test('under an open popup the label stays, wherever the pointer goes, until the popup closes', () => {
  const menu = run(on('vertical'), ['open', { field: 'vertical' }]);
  for (const e of [['point', {}], on('speed', '8'), down(), ['travel', { px: 50 }], ['release'], ['cancel']]) assert.equal(step(menu, ...e), menu);
  assert.equal(step(menu, 'close'), IDLE);
});

test('a contact that goes takes every state with it, and a late event of the old one changes nothing', () => {
  const ways = [run(on()), run(down()), run(down(), ['travel', { px: 9 }]), run(down('heading'), ['travel', { px: 9 }]), run(on('speed'), ['open', { field: 'speed' }])];
  assert.deepEqual(['IDLE', ...ways.map(s => s.at)].sort(), [...LABEL_STATES].sort(), 'every state');
  for (const s of ways) assert.equal(step(s, 'gone'), IDLE);
  for (const e of ['travel', 'release', 'cancel', 'open', 'close', 'gone']) assert.equal(step(IDLE, e, { px: 99, field: 'speed' }), IDLE);
});

test('the value lit is the one a click or the popup is about, not while the label is dragged', () => {
  assert.equal(litField(run(on('speed'))), 'speed');
  assert.equal(litField(run(down('speed'), ['travel', { px: 9 }])), null);
  assert.equal(litField(run(down('heading'), ['travel', { px: 9 }])), 'heading');
});
