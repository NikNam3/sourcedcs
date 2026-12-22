import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

/* The CWT table (STATE-MODEL-PLAN-S4-ALERTS Task 18; JO 7360.1K Appendix A). */

const require = createRequire(import.meta.url);
const { CWT_BY_TYPE, cwtOf } = require('../src/aircraft/aircraft-cwt.js');
const { WAKE_BY_TYPE } = require('../src/aircraft/aircraft-data.js');

test('every designator with an ICAO wake category has a CWT, and no other', () => {
  assert.deepEqual(Object.keys(WAKE_BY_TYPE).filter(t => !CWT_BY_TYPE[t]), [], 'add the type to aircraft-cwt.js from JO 7360.1 Appendix A');
  assert.deepEqual(Object.keys(CWT_BY_TYPE).filter(t => !WAKE_BY_TYPE[t]), []);
  assert.ok(Object.values(CWT_BY_TYPE).every(c => /^[A-I]$/.test(c)));
});

test('the rows the research quoted (live-test-faa.md Q4), and a type without one', () => {
  assert.deepEqual(['F16', 'K35R', 'B763', 'C130', 'T38', 'A10'].map(cwtOf), ['G', 'C', 'C', 'F', 'I', 'G']);
  assert.equal(cwtOf('ZZZZ'), null);
});
