// The closed Position role vocabulary (docs/adr/0132 §2, docs/wip/DES-ROLES.md §4.1).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { ROLES, ROLE_NAMES, FILE_ROLES, isRole, isFileRole } = require('../src/efsp/authority/roles.js');

const EXPECTED = ['OPS', 'CD', 'GC', 'LC', 'LOCAL_ASSIST', 'AP', 'PAR', 'CTR', 'TAC_C2', 'AIC', 'GCI', 'JTAC',
  'CV_MARSHAL', 'CV_PRIFLY', 'CV_APP', 'CV_DEP', 'RANGE'];

test('the vocabulary is the seventeen roles, in order, each its own name', () => {
  assert.deepEqual([...ROLE_NAMES], EXPECTED);
  for (const name of EXPECTED) assert.equal(ROLES[name], name);
  assert.deepEqual(Object.keys(ROLES), EXPECTED);
  assert.ok(Object.isFrozen(ROLES) && Object.isFrozen(ROLE_NAMES) && Object.isFrozen(FILE_ROLES));
});

test('RANGE is a role but never one a facility file may give', () => {
  assert.equal(isRole('RANGE'), true);
  assert.equal(isFileRole('RANGE'), false);
  assert.deepEqual([...FILE_ROLES], EXPECTED.filter(r => r !== 'RANGE'));
  assert.equal(isFileRole('CV_DEP'), true);
});

test('anything else is not a role', () => {
  for (const x of ['lc', 'TWR', '', undefined, null, 3, {}]) {
    assert.equal(isRole(x), false, String(x));
    assert.equal(isFileRole(x), false, String(x));
  }
});
