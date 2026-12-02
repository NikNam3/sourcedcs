// docs/adr/0174 (DES-RELEASE-2 §3.3, §3.5, §3.6): the effective release, first match, and the takeoff refusal.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { effectiveRelease, takeoffRefusal, isReleased, RELEASE_ANSWERS } = await import('../src/efsp/release/release-gate.js');
const { DEPARTURE_RELEASE_STATES } = await import('../src/efsp/flight-data-store.js');

const MIN = 60 * 1000;
const NOW = Date.UTC(2026, 0, 1, 14, 0);
const fd = (assigned = {}) => ({ assigned: { departureRelease: null, ...assigned } });
const AP = { facilityId: 'INCIRLIK', positionId: 'AP' };
const run = (args) => effectiveRelease({ selfHeld: false, flightData: fd(), mode: 'AUTO', request: null, now: NOW, ...args });

test('the answer list is the flight data store\'s', () => {
  assert.deepEqual([...RELEASE_ANSWERS], [...DEPARTURE_RELEASE_STATES]);
});

test('§3.3 order: self beats an answer beats CD\'s time beats the switch', () => {
  const hold = fd({ departureRelease: 'HOLD_FOR_RELEASE', edctTimeUtc: NOW });
  assert.equal(run({ selfHeld: true, flightData: hold, mode: 'ON_REQ' }).source, 'SELF');
  assert.equal(run({ flightData: hold, mode: 'ON_REQ' }).source, 'ANSWER');
  assert.equal(run({ flightData: fd({ edctTimeUtc: NOW }), mode: 'ON_REQ' }).state, 'EDCT');
  assert.equal(run({ flightData: fd({ callForReleaseTimeUtc: NOW }), mode: 'ON_REQ' }).state, 'CALL_FOR_RELEASE');
  assert.deepEqual([run({ mode: 'ON_REQ' }).state, run({ mode: 'ON_REQ' }).source], ['RELEASE_REQUIRED', 'ON_REQ']);
  assert.deepEqual([run({}).state, run({}).source], ['RELEASED', 'AUTO']);
});

test('AUTO and SELF need no click; ON_REQ refuses RELEASE_REQUIRED and says whether it is requested', () => {
  assert.equal(takeoffRefusal(run({}), fd(), NOW), null);
  assert.equal(takeoffRefusal(run({ selfHeld: true, mode: 'ON_REQ' }), fd(), NOW), null);
  assert.deepEqual(takeoffRefusal(run({ mode: 'ON_REQ' }), fd(), NOW), { reason: 'RELEASE_REQUIRED', detail: 'release required' });
  const asked = run({ mode: 'ON_REQ', request: { state: 'OPEN' } });
  assert.equal(asked.requested, true);
  assert.deepEqual(takeoffRefusal(asked, fd(), NOW), { reason: 'RELEASE_REQUIRED', detail: 'release requested, no answer yet' });
});

test('HOLD names who holds it and the expected delay', () => {
  const f = fd({ departureRelease: 'HOLD_FOR_RELEASE', expectDelayMin: 10, releaseAnsweredBy: AP });
  assert.deepEqual(takeoffRefusal(run({ flightData: f }), f, NOW), { reason: 'RELEASE_REQUIRED', detail: 'held for release by AP, expect 10 min' });
});

test('REL AT is a "not before" with no upper bound; a void time passing makes it RELEASE_VOID', () => {
  const f = fd({ departureRelease: 'RELEASE_TIME', releaseTimeUtc: NOW + 10 * MIN, voidTimeUtc: NOW + 20 * MIN });
  assert.equal(takeoffRefusal(run({ flightData: f }), f, NOW).detail, 'release time not reached');
  assert.equal(takeoffRefusal(run({ flightData: f, now: NOW + 15 * MIN }), f, NOW + 15 * MIN), null);
  const late = run({ flightData: f, now: NOW + 20 * MIN });
  assert.equal(late.void, true);
  assert.equal(isReleased(late), false);
  assert.deepEqual(takeoffRefusal(late, f, NOW + 20 * MIN), { reason: 'RELEASE_VOID', detail: 'release void, request a new one' });
});

test('a release with no void time stays valid until airborne (ruling A a)', () => {
  const f = fd({ departureRelease: 'RELEASED' });
  const s = run({ flightData: f, now: NOW + 600 * MIN });
  assert.equal(s.void, false);
  assert.equal(takeoffRefusal(s, f, NOW + 600 * MIN), null);
});

test('CD\'s windows: EDCT not open yet, passed; call for release likewise', () => {
  const edct = fd({ edctTimeUtc: NOW, edctWindowStartUtc: NOW - 5 * MIN, edctWindowEndUtc: NOW + 5 * MIN });
  assert.equal(takeoffRefusal(run({ flightData: edct, now: NOW - 6 * MIN }), edct, NOW - 6 * MIN).detail, 'EDCT window is not open yet');
  assert.equal(takeoffRefusal(run({ flightData: edct }), edct, NOW), null);
  assert.match(takeoffRefusal(run({ flightData: edct }), edct, NOW + 6 * MIN).detail, /EDCT window has passed/);
  const cfr = fd({ callForReleaseTimeUtc: NOW, callForReleaseWindowStartUtc: NOW - 2 * MIN, callForReleaseWindowEndUtc: NOW + MIN });
  assert.match(takeoffRefusal(run({ flightData: cfr }), cfr, NOW + 2 * MIN).detail, /call-for-release window has passed/);
});
