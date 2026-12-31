// The flows of the deck's jobs and the engine that walks them (src/flight/ship/deck/crew/{flows,flow-run,kinds}.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { FLOWS, ACTIONS, problemsOf } = require('../src/flight/ship/deck/crew/flows.js');
const { begin, advance } = require('../src/flight/ship/deck/crew/flow-run.js');
const { KINDS, whoIs } = require('../src/flight/ship/deck/crew/kinds.js');

const MIN = 60_000;

test('every flow holds: arrows lead somewhere, all of it is reached, it ends, a pilot is never waited for without a limit', () => {
  assert.deepEqual(problemsOf(FLOWS), []);
  const bad = structuredClone(FLOWS);
  delete bad.N.steps.isSent.late; bad.T.steps.connect.next = 'nowhere'; bad.L.steps.end = { act: 'call', flow: 'L', next: 'end' };
  const said = problemsOf(bad).join('\n');
  for (const text of ['N.isSent: waits for a pilot without a limit', 'T.connect: arrow to nowhere', 'L.toJet: never comes to an end', 'L: calls itself']) assert.ok(said.includes(text), text);
});

test('every kind has a flow, and everybody its flow and the flows that calls name has a post', () => {
  for (const kind of Object.keys(KINDS)) {
    const inside = (id) => [id, ...Object.values(FLOWS[id].steps).filter(s => s.act === 'call').flatMap(s => inside(s.flow))];
    for (const id of inside(kind)) for (const [k, s] of Object.entries(FLOWS[id].steps)) if (ACTIONS.includes(s.act)) assert.ok(whoIs(kind, s.who), `${kind}: ${id}.${k} ${s.who}`);
  }
});

/** A board where every action is done `ms` after its order, and looks answer from `says`. */
function walk(kind, says, { ms = 10_000, signMs = ms, untilMs = 60 * MIN, standsMs = () => 0 } = {}) {
  let at = begin(FLOWS, kind, 0), now = 0; const given = [], doneAt = new Map();
  for (; at.length && now <= untilMs; now += 1000) {
    const key = (f) => `${f.flow}.${f.step}`;
    const out = advance(FLOWS, at, { look: (l) => says(l, now), isDone: (_, f) => now >= (doneAt.get(key(f)) ?? Infinity), standsMs: () => standsMs(now) }, now);
    for (const o of out.orders) { given.push(`${o.flow}.${o.step}`); doneAt.set(key(o), now + (o.act === 'signal' && o.late ? signMs : ms)); }
    assert.deepEqual(structuredClone(out.at), out.at, 'plain data, it is stored');
    at = out.at;
  }
  return { given, minutes: now / MIN, isOver: at.length === 0 };
}

test('a tow: the tractor onto the bar that is on the jet, the way, the chocks, the pull; then the chocks before the tractor lets go of the bar', () => {
  const says = (l) => ({ 'claim ': true, 'C OFF': true, 'H HOOKED': true })[`${l.of} ${l.is}`];
  assert.deepEqual(walk('T', says).given, ['T.connect', 'T.chocksOff', 'T.again', 'T.pull', 'SAFE.on', 'SAFE.letGo']);
});

test('a pilot gets into a jet with its bar on: it is off and in a rack before he gets the sign to start, and his chocks come off last', () => {
  const says = (l) => ['H CONNECTED', 'A COLD', 'claim ', 'Z SENT'].includes(`${l.of} ${l.is}`);
  assert.deepEqual(walk('N', says).given, ['N.nose', 'N.barOff', 'AWAY.toRack', 'AWAY.stow', 'N.begin', 'N.chocks', 'N.pass']);
  assert.deepEqual(walk('PUT', () => false).given, ['BAR.toRack', 'BAR.take', 'BAR.bring', 'PUT.on']);
});

test('the dumbest pilot does nothing at all: every job for him comes to an end', () => {
  for (const kind of ['N', 'V', 'G', 'CRASH']) for (const isSent of [true, false]) {
    const says = (l) => l.of === 'claim' || l.of === 'H' || (l.of === 'C' && l.is === 'OFF') || (l.of === 'Z' && l.is === 'SENT' && isSent) || (l.of === 'Z' && l.is === 'still coming: yes');
    const got = walk(kind, says, { signMs: Infinity, standsMs: (now) => now });
    assert.ok(got.isOver && got.minutes <= 16, `${kind} ${isSent}: ${got.minutes} min`);
  }
});

test('a question that goes round waits for the next second, and a pilot who rolls slowly is not given up', () => {
  assert.equal(walk('S', (l) => l.of === 'Y' && l.is === 'LAUNCHING', { untilMs: MIN }).isOver, false);
  assert.equal(walk('G', (l) => l.of === 'claim' || l.of === 'C' || l.is === 'SENT', { signMs: Infinity, untilMs: 10 * MIN }).isOver, false);
});
