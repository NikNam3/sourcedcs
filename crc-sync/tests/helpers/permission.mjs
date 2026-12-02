// Every permission predicate (canMutate, canActOnState, mayActBesideOwner, ...) is built from a facility config
// (src/efsp/permission.js's createPermission: the classes and the roles), not read from a module singleton. A test that
// wants the shipped answers builds them here. Call it AFTER the test set its env, like any other config read.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

export function classPermission(facilityConfig = require('../../src/efsp/facility-config.js').createFacilityConfig()) {
  const permission = require('../../src/efsp/permission.js');
  return permission.createPermission({ classOf: facilityConfig.getPositionClass, directory: permission.directoryOf(facilityConfig) });
}
