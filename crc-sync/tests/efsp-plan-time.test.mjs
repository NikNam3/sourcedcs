// A filed plan's time (DES-V26 §3.2): depTime is real-world Zulu, dated by DOF or fixed at the next occurrence at or
// after the filing (or amend) time less 30 min; the Board shows it in mission time, converted only by plan-time.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { realDepartureMs, toMissionMs, toRealMs, toMissionHhmm, RESHIFT_MS } = require('../src/flight-runtime/plans/plan-time.js');

const at = (h, m, d = 3) => Date.UTC(2026, 11, d, h, m);
const iso = (ms) => new Date(ms).toISOString();

test('realDepartureMs: DOF dates the HHMM', () => {
  assert.equal(realDepartureMs({ depTime: '1930', otherInfo: 'DOF/261203', submittedAt: iso(at(1, 0, 1)) }), at(19, 30));
  assert.equal(realDepartureMs({ depTime: '1930', otherInfo: 'RMK/X DOF/261205 ORGN/Y' }), at(19, 30, 5));
});

test('realDepartureMs: no DOF, the next occurrence at or after the filing time less 30 min, fixed for good', () => {
  assert.equal(realDepartureMs({ depTime: '1930', otherInfo: '', submittedAt: iso(at(18, 0)) }), at(19, 30));
  assert.equal(realDepartureMs({ depTime: '0010', otherInfo: '', submittedAt: iso(at(23, 50)) }), at(0, 10, 4));
  assert.equal(realDepartureMs({ depTime: '2350', submittedAt: iso(at(0, 10, 4)) }), at(23, 50, 3));
  // Filed a few minutes late for "now": today, within the 30 min tolerance.
  assert.equal(realDepartureMs({ depTime: '1735', submittedAt: iso(at(18, 0)) }), at(17, 35));
  assert.equal(realDepartureMs({ depTime: '1730', submittedAt: iso(at(18, 0)) }), at(17, 30));
  // Earlier than that is tomorrow, the next occurrence, never one that has passed.
  assert.equal(realDepartureMs({ depTime: '1729', submittedAt: iso(at(18, 0)) }), at(17, 29, 4));
  assert.equal(realDepartureMs({ depTime: '0600', submittedAt: iso(at(18, 0)) }), at(6, 0, 4));
});

test('realDepartureMs: an amended plan is dated by amendedAt', () => {
  const plan = { depTime: '0100', otherInfo: '', submittedAt: iso(at(2, 0)), amendedAt: iso(at(22, 0)) };
  assert.equal(realDepartureMs(plan), at(1, 0, 4));
});

test('realDepartureMs: no time of day, or nothing to date it by, is null', () => {
  assert.equal(realDepartureMs({ depTime: '25xx', otherInfo: 'DOF/261203' }), null);
  assert.equal(realDepartureMs({ depTime: '2500', submittedAt: iso(at(1, 0)) }), null);
  assert.equal(realDepartureMs({ depTime: '1930', otherInfo: '' }), null);
  assert.equal(realDepartureMs({ depTime: '1930', submittedAt: 'not a date' }), null);
});

test('toMissionMs / toRealMs shift by mission now minus wall now', () => {
  assert.equal(toMissionMs(at(19, 30), at(19, 0), at(6, 0)), at(6, 30));
  assert.equal(toMissionMs(at(19, 30), at(19, 0), at(5, 50)), at(6, 20));
  assert.equal(toRealMs(at(6, 30), at(19, 0), at(6, 0)), at(19, 30));
  assert.equal(toRealMs(toMissionMs(at(19, 30), at(19, 0), at(5, 50)), at(19, 0), at(5, 50)), at(19, 30));
  assert.equal(RESHIFT_MS, 60000);
});

test('toMissionHhmm: a real-world time as the mission clock\'s HHMM, or empty', () => {
  assert.equal(toMissionHhmm(at(19, 30), at(19, 0), at(6, 0)), '0630');
  assert.equal(toMissionHhmm(at(0, 5, 4), at(23, 0), at(23, 30)), '0035');
  assert.equal(toMissionHhmm(null, at(19, 0), at(6, 0)), '');
});
