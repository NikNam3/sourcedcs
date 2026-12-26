// The closed Position role vocabulary (docs/adr/0132 §2, docs/wip/DES-ROLES.md §4.1).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { ROLES, ROLE_NAMES, isRole } = require('../src/facility/roles.js');

const EXPECTED = ['OPS', 'CD', 'GC', 'LC', 'LOCAL_ASSIST', 'AP', 'PAR', 'CTR', 'TAC_C2', 'AIC', 'GCI', 'JTAC',
  'CV_MARSHAL', 'CV_PRIFLY', 'CV_APP', 'CV_DEP', 'CV_BRIDGE', 'CV_HANDLER', 'CV_STRIKE'];

test('the vocabulary is the nineteen roles, in order, each its own name', () => {
  assert.deepEqual([...ROLE_NAMES], EXPECTED);
  for (const name of EXPECTED) { assert.equal(ROLES[name], name); assert.equal(isRole(name), true); }
  assert.deepEqual(Object.keys(ROLES), EXPECTED);
  assert.ok(Object.isFrozen(ROLES) && Object.isFrozen(ROLE_NAMES));
});

test('anything else is not a role', () => {
  for (const x of ['lc', 'TWR', 'RANGE', '', undefined, null, 3, {}]) {
    assert.equal(isRole(x), false, String(x));
  }
});
