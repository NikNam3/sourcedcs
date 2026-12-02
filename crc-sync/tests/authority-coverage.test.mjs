import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

// Plan §9 point 8 (AUTH): capability rows are keyed by role in the authority registry (doctrine, in
// code, H88; docs/wip/DES-ROLES.md §4.2), and the facility JSON lists which Positions a Facility has and the role of each
// (data). This holds the two to each other: every role of every shipped Position is registered by a family, and every
// registered role is held by some shipped Position. A test, not a start-up check, while index.js is DATA-1's (BACKCOMPAT makes it loud).
// A using-agency (range) Position is refused by class (authority/classes.js) and needs no family.

const require = createRequire(import.meta.url);
const facilityConfig = require('../src/efsp/facility-config.js').createFacilityConfig();
const authority = require('../src/efsp/authority');
const { NO_STRIP_OP_CLASSES } = require('../src/efsp/authority/classes.js');

const configured = () => facilityConfig.getFacilityIds().flatMap(f => facilityConfig.getPositionSet(f).map(p => ({ f, p })))
  .filter(({ p }) => !NO_STRIP_OP_CLASSES.has(facilityConfig.getPositionClass(p)));

test('every role of every Position a shipped Facility lists is registered by a Position family (RANGE excepted)', () => {
  const rows = configured();
  assert.ok(rows.length >= 15, `found ${rows.length}`); // 15 since the RSU went (docs/adr/0126)
  for (const { f, p } of rows) {
    const role = facilityConfig.roleOf(p);
    assert.ok(authority.roleFamilyOf(role), `${f}/${p} has role ${role}, which no Position family in authority/ registers`);
  }
});

test('every registered role is held by some shipped Position', () => {
  const held = new Set(configured().map(r => facilityConfig.roleOf(r.p)));
  for (const role of authority.registeredRoles()) assert.ok(held.has(role), `${role} (${authority.roleFamilyOf(role)}) is held by no shipped Position`);
});
