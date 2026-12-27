// What the review of the ship's panels found (ADR 0226): each of these went wrong for a controller.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, look, placeOf, MIN } from './helpers/ship-kit.mjs';
import { createSweepPicture } from '../app/public/js/panels/ship/radar/sweep-picture.js';
import { eventsOf } from '../app/public/js/panels/ship/board/board-model.js';
import { nextEvent, readTime } from '../app/public/js/panels/ship/airplan/airplan-model.js';
import { menuOf, MARSHAL_MENU, TOWER_MENU } from '../app/public/js/panels/ship/aircraft-menu.js';
import { placeOfKey } from '../app/public/js/panels/ship/ask-value.js';

const jetOf = (f, side) => f.snapshot.shipAircraft.find(a => a.side === side);

/** A canvas of 8 pixels in a window whose frames are given by hand. */
function fakeCanvas() {
  let frames = [], pictures = 0, time = 0;
  const ctx = { createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), fillRect() {}, putImageData() { pictures += 1; } };
  const doc = { defaultView: { requestAnimationFrame: (f) => frames.push(f) }, createElement: () => ({ getContext: () => ctx }) };
  const canvas = { width: 8, height: 8, isConnected: true, offsetParent: {}, ownerDocument: doc, getContext: () => ctx };
  const run = (n) => { const before = pictures; for (let i = 0; i < n; i++) { const now = frames; frames = []; time += 100; for (const f of now) f(time); } return pictures - before; };
  return { canvas, run, waiting: () => frames.length };
}
const SCENE = () => ({ now: 0, at: { lat: 35, lon: 34 }, halfNm: 10, middle: [0, 0], gain: 50, sea: 45, trailMin: 0, wind: { fromDeg: 0, kt: 0 }, contacts: [], heightAt: null, wake: { pathOf: () => [], ids: () => [] } });

test('a radar turns again when its tab comes back to the front', () => {
  const { canvas, run, waiting } = fakeCanvas();
  const picture = createSweepPicture(canvas, SCENE, { rpm: 30, beamDeg: 2, landDb: 0, isRound: true, echo: () => [1, 1, 1], trail: () => [1, 1, 1] });
  assert.equal(run(10), 10);
  canvas.isConnected = false;
  run(3);
  assert.equal(waiting(), 0, 'nothing runs behind a closed panel');
  canvas.isConnected = true;
  picture.wake();
  picture.wake();
  assert.equal(run(10), 10);
});

test('the board keeps the events under way, not those that are over', () => {
  const four = (f, others) => {
    placeOf(f).facts.airPlan.values.windows = [];
    f.snapshot.shipAircraft = f.snapshot.shipAircraft.filter(a => ['405', '406'].includes(a.side));
    jetOf(f, '405').facts.launch.values.event = 4;
    jetOf(f, '406').facts.launch.values.event = others ? null : 4;
    const gone = f.picture.cameBack[0];
    f.picture.cameBack = [1, 2, 3].map(event => ({ ...gone, id: `gone${event}`, event }));
  };
  load((f) => four(f, false));
  assert.deepEqual(eventsOf(look()).map(e => e.event), [2, 3, 4]);
  load((f) => four(f, true));
  assert.deepEqual(eventsOf(look()).map(e => e.event), [3, 4, null]);
});

test('no window is asked for farther ahead than a time of day can say', () => {
  load((f) => { const [w] = placeOf(f).facts.airPlan.values.windows; Object.assign(w, { kind: 'LAUNCH', startAt: f.picture.now + 9 * 60 * MIN }); placeOf(f).facts.airPlan.values.windows = [w]; });
  const l = look();
  l.windows = [{ kind: 'LAUNCH', startAt: l.now + 9 * 60 * MIN, event: 1 }];
  assert.deepEqual(nextEvent(l), []);
  const now = Date.UTC(2020, 5, 1, 12, 50);
  assert.equal(readTime('0155', now), null);
  assert.equal(readTime('2300', now), now + 610 * MIN);
});

test('whose jet it is, and its side number, are in the menus of Marshal and the tower', () => {
  const words = [{ text: 'LINK PYTHON11', fact: 'shipAircraft' }, { text: 'SIDE ', open: true, fact: 'shipAircraft' }];
  for (const menu of [MARSHAL_MENU, TOWER_MENU]) assert.deepEqual(menuOf(words, menu).map(x => x.label), ['LINK PYTHON11', 'SIDE NUMBER']);
});

test('a menu opens where the key was pressed, also when the panel has drawn itself anew since', () => {
  const doc = {}, key = { ownerDocument: doc, getBoundingClientRect: () => ({ left: 5 }) }, place = placeOfKey(key);
  key.getBoundingClientRect = () => ({ left: 0 });
  assert.deepEqual([place.getBoundingClientRect().left, place.ownerDocument], [5, doc]);
});
