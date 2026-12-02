// positionRoles and displayOrder in every facility file (docs/adr/0132 §2, docs/wip/DES-ROLES.md §4.1, §4.5).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { validateFacilityConfig } = require('../src/efsp/facility-schema.js');

const shipped = (name) => JSON.parse(fs.readFileSync(new URL(`../config/efsp-facility-${name}.json`, import.meta.url), 'utf8'));
const incirlik = () => shipped('incirlik');
const detail = (cfg) => validateFacilityConfig(cfg, 'INCIRLIK').detail || '';

test('the shipped Incirlik file validates', () => {
  assert.equal(validateFacilityConfig(incirlik(), 'INCIRLIK').ok, true);
});

test('positionRoles is required, for every Position, with a file role', () => {
  let cfg = incirlik(); delete cfg.positionRoles;
  assert.match(detail(cfg), /missing required key positionRoles/);
  cfg = incirlik(); delete cfg.positionRoles.GC;
  assert.match(detail(cfg), /positionRoles has no role for Position GC/);
  for (const bad of ['RANGE', 'gc', 3]) {
    cfg = incirlik(); cfg.positionRoles.GC = bad;
    assert.match(detail(cfg), /positionRoles\.GC .*not a role/, String(bad));
  }
  cfg = incirlik(); cfg.positionRoles.XX = 'GC';
  assert.match(detail(cfg), /positionRoles names unknown Position XX/);
});

test('displayOrder is required and a positive integer', () => {
  let cfg = incirlik(); delete cfg.displayOrder;
  assert.match(detail(cfg), /missing required key displayOrder/);
  for (const bad of [0, -1, 1.5, '1', Number.NaN]) {
    cfg = incirlik(); cfg.displayOrder = bad;
    assert.match(detail(cfg), /displayOrder (must be a positive integer|must be a number)/, String(bad));
  }
});

test('the shipped files carry the roles and display order of the plan', () => {
  const same = (ids) => Object.fromEntries(ids.map(id => [id, id]));
  const expect = {
    incirlik: [1, same(['OPS', 'CD', 'GC', 'LC', 'AP', 'PAR'])],
    center: [2, same(['CTR'])],
    tactical: [3, same(['TAC_C2', 'AIC', 'GCI', 'JTAC'])],
    carrier: [4, { CV_MARSHAL: 'CV_MARSHAL', CV_PRIFLY: 'CV_PRIFLY', CV_APP1: 'CV_APP', CV_APP2: 'CV_APP', CV_DEP: 'CV_DEP' }],
  };
  for (const [name, [order, roles]] of Object.entries(expect)) {
    const cfg = shipped(name);
    assert.equal(cfg.displayOrder, order, name);
    assert.deepEqual(cfg.positionRoles, roles, name);
    assert.equal(validateFacilityConfig(cfg, cfg.facility).ok, true, name);
  }
});
