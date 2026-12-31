// The pilot whatever he does, and the loudspeaker (src/flight/ship/deck/crew/{pilot,calls}.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const P = require('../src/flight/ship/deck/crew/pilot.js');
const C = require('../src/flight/ship/deck/crew/calls.js');

const MIN = 60_000, jet = (more = {}) => ({ f: 0, r: 0, kt: 0, isAirborne: false, hasEngines: true, isInWires: false, catapult: null, ...more });
const where = (more = {}) => ({ isTold: false, isHeld: false, isInWay: false, hasHandler: false, ...more });

/** He stands from 0 on: what is due of him, minute by minute. */
function stands(w, untilMin = 20, seenAt = () => jet()) {
  let pilot = P.follow(null, jet(), 0); const said = [];
  for (let now = 0; now <= untilMin * MIN; now += 1000) {
    pilot = P.follow(pilot, seenAt(now), now);
    const due = P.dueOf(pilot, w, now);
    if (!due) continue;
    said.push(`${now / MIN} ${due.what}${due.leftMin ? ` ${due.leftMin}` : ''}`);
    if (due.what === 'WARN') pilot = P.warn(pilot, due.leftMin, now); else if (due.what === 'GIVE_UP') pilot = P.giveUp(pilot); else break;
  }
  return said;
}

test('one who was told to move and stands: given up after 2 minutes, warned after 10 and 14, removed after 15 where nobody is HANDLER', () => {
  assert.deepEqual(stands(where({ isTold: true })), ['2 GIVE_UP', '10 WARN 5', '14 WARN 1', '15 REMOVE']);
  assert.deepEqual(stands(where({ isTold: true, hasHandler: true })), ['2 GIVE_UP']);
  assert.deepEqual(stands(where({ isInWay: true })), ['10 WARN 5', '14 WARN 1', '15 REMOVE']);
});

test('nobody is removed at his own parking place, while he is held, or while he moves on', () => {
  assert.deepEqual(stands(where()), []);
  assert.deepEqual(stands(where({ isTold: true, isHeld: true })), []);
  assert.deepEqual(stands(where({ isTold: true }), 40, (now) => jet({ f: now / MIN * 2.5 })), [], 'creeping on, slower than it can be measured');
});

test('never removed without a word before, also when nobody watched for a while', () => {
  const pilot = P.follow(null, jet(), 0);
  assert.deepEqual(P.dueOf(pilot, where({ isInWay: true }), 30 * MIN), { what: 'WARN', leftMin: 1 });
  assert.equal(P.removable(P.warn(pilot, 1, 0), 30_000), false);
  assert.equal(P.removable(P.warn(pilot, 1, 0), MIN), true);
});

test('what his jet does is measured: every state can follow every other', () => {
  const of = (more) => P.stateOf(more && jet(more));
  assert.deepEqual([of({ hasEngines: false }), of({}), of({ hasEngines: null }), of({ kt: 6 }), of({ catapult: '2' }), of({ isInWires: true }), of({ isAirborne: true }), P.stateOf(null)], ['COLD', 'RUNNING', 'RUNNING', 'ROLLING', 'ON_CATAPULT', 'IN_THE_WIRES', 'AIRBORNE', 'GONE']);
});

const quiet = { landingArea: 'CLOSED', recoveryInMin: null, launching: [], isTurning: false, startInMin: null, wires: null };
test('a call belongs to a change, and is made once', () => {
  const ids = (a, b) => C.callsFor({ ...quiet, ...a }, { ...quiet, ...b }).map(c => c.id);
  assert.deepEqual(ids({}, {}), []);
  assert.deepEqual(ids({ recoveryInMin: 15.01 }, { recoveryInMin: 15 }), ['MAN']);
  assert.deepEqual(ids({ recoveryInMin: 14 }, { recoveryInMin: 13.9 }), []);
  assert.deepEqual([ids({}, { landingArea: 'READY' }), ids({ landingArea: 'READY' }, { landingArea: 'FOUL' }), ids({ landingArea: 'FOUL' }, { landingArea: 'READY' })], [['LAND'], ['FOUL'], []]);
  assert.deepEqual(ids({ launching: ['1'] }, { launching: ['1', '2'], wires: 'PUMP', isTurning: true }), ['TURN', 'PUMP']);
});

test('one at a time: what is urgent breaks in, what is old is dropped, the same is not repeated at once', () => {
  let line = C.ask(C.EMPTY, [{ id: 'START' }, { id: 'PUMP' }], 0), got = C.next(line, 0);
  assert.equal(got.say.id, 'START');
  assert.equal(C.next(got.line, 1000).say, null, 'it is still speaking');
  line = C.ask(got.line, [{ id: 'FOUL' }], 2000); got = C.next(line, 2000);
  assert.equal(got.say.id, 'FOUL');
  assert.equal(C.ask(got.line, [{ id: 'FOUL' }], 5000).waiting.some(w => w.id === 'FOUL'), false);
  assert.equal(C.next(got.line, 11_000).say, null, 'PUMP is too old by now');
});

test('one who sleeps while we make him wait again and again is removed all the same, only later', () => {
  let pilot = P.follow(null, jet(), 0), removedAt = null;
  for (let now = 1000; removedAt === null && now <= 60 * MIN; now += 1000) {
    pilot = P.follow(pilot, jet(), now, now % (3 * MIN) < MIN); // a minute of every three a director is still on his way
    const due = P.dueOf(pilot, where({ isTold: true, isHeld: now % (3 * MIN) < MIN }), now);
    if (due?.what === 'WARN') pilot = P.warn(pilot, due.leftMin, now); else if (due?.what === 'GIVE_UP') pilot = P.giveUp(pilot); else if (due) removedAt = now;
  }
  assert.ok(removedAt > 20 * MIN && removedAt < 25 * MIN, `${removedAt / MIN}`);
});
