// Facility files a test writes into the facility directory (CRCSYNC_EFSP_FACILITY_DIR, docs/adr/0172): a Facility
// that exists only there, with Incirlik's ground roles under new ids.
//
//   writeFacility(paths.file('facilities'), testfield({ arrivalFrom: { TF_LC: ['CTR'] } }));
//   for (const f of generatedFacilities(12)) writeFacility(dir, f);
import fs from 'node:fs';
import path from 'node:path';

const GROUND_ROLES = { OPS: 'OPS', CD: 'CD', GC: 'GC', LC: 'LC' };
const GROUND_CLASSES = { OPS: 'BASOPS', CD: 'MILITARY_ATC', GC: 'MILITARY_ATC', LC: 'MILITARY_ATC' };

/** A complete facility file with OPS, CD, GC and LC as `<prefix>_OPS`, ... */
export function groundFacility(prefix, facilityId, displayOrder) {
  const roles = Object.fromEntries(Object.keys(GROUND_ROLES).map(r => [`${prefix}_${r}`, GROUND_ROLES[r]]));
  const ids = Object.keys(roles);
  return {
    facility: facilityId, displayOrder, positions: ids,
    positionClasses: Object.fromEntries(ids.map(id => [id, GROUND_CLASSES[roles[id]]])),
    positionRoles: roles, positionLetters: {}, consolidation: {}, handBack: {},
    positionRadars: Object.fromEntries(ids.map(id => [id, []])), hiddenBlocks: {},
    bays: Object.fromEntries(ids.map(id => [id, [{ bayId: `${id.toLowerCase()}-bay`, rackIds: ['r1'] }]])),
    dataOnly: false, standingReleases: [], aitAuthorized: false,
  };
}

/** TESTFIELD (displayOrder 5): TF_OPS, TF_CD, TF_GC, TF_LC; `overrides` replaces top-level keys. */
export function testfield(overrides = {}) {
  return { ...groundFacility('TF', 'TESTFIELD', 5), ...overrides };
}

/** `n` Facilities GEN1..GENn (displayOrder 10 + i), Positions G<i>_OPS ... G<i>_LC. */
export function generatedFacilities(n) {
  return Array.from({ length: n }, (_, k) => groundFacility(`G${k + 1}`, `GEN${k + 1}`, 10 + k + 1));
}

/** Writes `config` as efsp-facility-<facility, lower-cased>.json in `dir` (made if missing); returns the path. */
export function writeFacility(dir, config) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `efsp-facility-${config.facility.toLowerCase()}.json`);
  fs.writeFileSync(file, JSON.stringify(config));
  return file;
}
