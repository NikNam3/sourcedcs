/* HELM (panels/ship/helm/): what it says and what its keys order, on a session of the real server. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { keysIn, load, look, placeOf, text, MIN } from './helpers/ship-kit.mjs';
import { helmAlarms, inForce, kept, ordersOf, pressed, readCourse, readSpeed, turnsAhead, wordsOf } from '../app/public/js/panels/ship/helm/helm-model.js';
import { helmSlots } from '../app/public/js/panels/ship/helm/helm-view.js';

const byHand = (more = {}) => (f) => { Object.assign(placeOf(f).facts.shipOrder, { state: 'MANUAL' }); Object.assign(placeOf(f).facts.shipOrder.values, { courseDeg: 90, kt: 12, ...more }); };
const slots = (more = {}) => helmSlots({ look: look(), want: null, isAsking: false, mine: { hat: 'H', reason: '' }, deckDeg: 9, ...more });

test('under TRACK CONTROL the keys are off, only MANUAL can be pressed', () => {
  load();
  const s = slots();
  assert.deepEqual([s.set, s.engine, s.knots].flatMap(keysIn).filter(k => !k.isOff).map(k => k.text), ['TRACK CONTROL', 'MANUAL']);
  assert.equal(pressed({ look: look(), want: null, a: 'crs', v: '10' }), null);
  assert.match(text(s.compare), /HEADWIND 27 27/);
});

test('a session that may not order her sees no key that works', () => {
  load(byHand());
  const s = slots({ mine: { hat: null, reason: 'BRIDGE may' } });
  assert.deepEqual([s.set, s.engine, s.knots].flatMap(keysIn).filter(k => !k.isOff), []);
});

test('by hand: courses add up over 360, speeds stop at their limits, and are said as one line', () => {
  load(byHand({ courseDeg: 355 }));
  const l = look();
  let want = pressed({ look: l, want: null, a: 'crs', v: '10' });
  assert.deepEqual(want, { courseDeg: 5 });
  want = pressed({ look: l, want, a: 'kt', v: '-1' });
  assert.equal(wordsOf(want), 'HELM 005/11');
  assert.equal(wordsOf({ kt: 20 }, { isConfirmed: true }), 'HELM /20 CFM');
  assert.deepEqual(pressed({ look: l, want: { kt: 30 }, a: 'kt', v: '1' }), { kt: 30 });
  assert.deepEqual(ordersOf(l, want), { courseDeg: 5, kt: 11, isTyped: true });
  assert.deepEqual(pressed({ look: l, want: null, a: 'crs', v: '5' }), { courseDeg: 360 }, 'north is 360');
});

test('MANUAL keeps what is in force; with no plan, the course and speed she has', () => {
  load();
  assert.deepEqual(kept(look()), inForce(look()));
  load((f) => { const p = f.picture; p.ordered = null; p.at = { ...p.at, headingDeg: 247.6, kt: 3.2 }; });
  assert.deepEqual(kept(look()), { courseDeg: 248, kt: 5 }, 'and never slower than can be ordered');
  load((f) => { f.picture.ordered = null; f.picture.at = null; });
  assert.deepEqual(kept(look()), {}, 'nobody knows how she sails');
});

test('INTO WIND takes the best course and speed; without a wind there is none', () => {
  load(byHand());
  assert.deepEqual(Object.keys(pressed({ look: look(), want: null, a: 'wind' })), ['courseDeg', 'kt']);
  load((f) => { byHand()(f); f.picture.intoWind = f.picture.wind = f.picture.overDeck = null; });
  assert.equal(pressed({ look: look(), want: null, a: 'wind' }), null);
  assert.ok(keysIn(slots().set).find(k => k.a === 'wind').isOff);
});

test('typed values: a course 1 to 360, a speed 5 to 30', () => {
  assert.deepEqual(['0', '1', '360', '361', '9A', ''].map(readCourse), [null, 1, 360, null, null, null]);
  assert.deepEqual(['4', '5', '30', '31'].map(readSpeed), [null, 5, 30, null]);
});

test('alarms: only what is wrong', () => {
  load();
  assert.deepEqual(helmAlarms(look()), []);
  load((f) => { byHand({ why: 'EDGE' })(f); f.picture.motion = { state: 'LOST', isWindAlarm: true }; placeOf(f).steering.edgeAt = f.now + 9 * MIN; });
  assert.deepEqual(helmAlarms(look()).map(a => a.text), ['SHIP NOT SEEN', 'TRACK CONTROL OFF AT THE EDGE OF THE AREA', 'WIND OUT OF LIMITS', 'SEA ROOM', 'RECOVERY R1']);
});

test('before the first picture, and for a ship nobody steers: dashes, no error', () => {
  load((f) => { f.picture.id = 'OTHER'; delete placeOf(f).steering; });
  const s = slots();
  assert.match(text(s.compass), /HEADING – SPEED – TURN –/);
  assert.deepEqual(inForce(look()), { courseDeg: null, kt: null });
  assert.deepEqual(turnsAhead(look(), 6), []);
  assert.match(text(s.alarms), /NOT STEERED FROM HERE/);
});
