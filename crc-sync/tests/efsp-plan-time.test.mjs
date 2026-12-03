// A filed plan's time (DES-V26 §3.2): depTime is real-world Zulu, dated by DOF or fixed nearest the filing (or amend)
// time; the Board shows it in mission time, converted only by plan-time.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { realDepartureMs, toMissionMs, toRealMs, RESHIFT_MS } = require('../src/efsp/plan-post/plan-time.js');

const at = (h, m, d = 3) => Date.UTC(2026, 11, d, h, m);
const iso = (ms) => new Date(ms).toISOString();

test('realDepartureMs: DOF dates the HHMM', () => {
  assert.equal(realDepartureMs({ depTime: '1930', otherInfo: 'DOF/261203', submittedAt: iso(at(1, 0, 1)) }), at(19, 30));
  assert.equal(realDepartureMs({ depTime: '1930', otherInfo: 'RMK/X DOF/261205 ORGN/Y' }), at(19, 30, 5));
});

test('realDepartureMs: no DOF, the occurrence nearest the filing time, fixed for good', () => {
  assert.equal(realDepartureMs({ depTime: '1930', otherInfo: '', submittedAt: iso(at(18, 0)) }), at(19, 30));
  assert.equal(realDepartureMs({ depTime: '0010', otherInfo: '', submittedAt: iso(at(23, 50)) }), at(0, 10, 4));
  assert.equal(realDepartureMs({ depTime: '2350', submittedAt: iso(at(0, 10, 4)) }), at(23, 50, 3));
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
