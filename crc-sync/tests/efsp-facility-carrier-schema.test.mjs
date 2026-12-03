// A carrier facility file's approachButtons (docs/wip/DES-ROLES.md §4.3a, ROLES-PLAN-S5 Task S5): the lanes' radio
// buttons are data, checked at start-up, and on the wire in the Facility's facilityTopology entry.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { validateFacilityConfig } = require('../src/efsp/facility-schema.js');
const { createFacilityConfig } = require('../src/efsp/facility-config.js');

const SHIPPED = JSON.parse(fs.readFileSync(new URL('../config/efsp-facility-carrier.json', import.meta.url), 'utf8'));
const withButtons = (approachButtons) => ({ ...structuredClone(SHIPPED), approachButtons });

test('the shipped carrier file names its two lanes\' buttons, and they reach the wire', () => {
  assert.deepEqual(SHIPPED.approachButtons, { CV_APP1: 15, CV_APP2: 17 });
  assert.equal(validateFacilityConfig(SHIPPED).ok, true);
  const wire = createFacilityConfig().topology.wireTopology();
  assert.deepEqual(wire.find(e => e.facilityId === 'CARRIER').approachButtons, { CV_APP1: 15, CV_APP2: 17 });
  assert.deepEqual(wire.find(e => e.facilityId === 'INCIRLIK').approachButtons, {});
});

test('a key that is not a CV_APP Position of the file, or a value that is not a button, is refused', () => {
  const detail = (b) => validateFacilityConfig(withButtons(b)).detail;
  assert.match(detail({ NOPE: 15 }), /approachButtons names NOPE, which is not a Position of this file/);
  assert.match(detail({ CV_MARSHAL: 15 }), /CV_MARSHAL, whose role is CV_MARSHAL, not CV_APP/);
  assert.match(detail({ CV_APP1: 0 }), /approachButtons\.CV_APP1 must be a whole button number 1\.\.99, not 0/);
  assert.match(detail({ CV_APP1: 1.5 }), /not 1\.5/);
  assert.match(detail([15]), /approachButtons must be an object/);
  assert.equal(validateFacilityConfig({ ...structuredClone(SHIPPED), approachButtons: undefined }).ok, true, 'optional');
});
