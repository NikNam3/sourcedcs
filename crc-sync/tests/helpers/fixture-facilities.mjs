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
    dataOnly: false, aitAuthorized: false,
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

/** Bays a departure walks through by NLA, each implying its state, for `<prefix>_OPS` ... `<prefix>_LC`. */
export function departureBays(prefix) {
  const bay = (id, impliesState) => ({ bayId: `${prefix.toLowerCase()}-${id}`, rackIds: ['main'], ...(impliesState ? { impliesState } : {}) });
  return {
    [`${prefix}_OPS`]: [bay('ops-proposed', 'PROPOSED')],
    [`${prefix}_CD`]: [bay('cd-pending', 'PENDING_CLEARANCE'), bay('cd-cleared', 'CLEARED')],
    [`${prefix}_GC`]: [bay('gc-pushback', 'READY'), bay('gc-taxi', 'TAXI')],
    [`${prefix}_LC`]: [bay('lc-queue', 'RUNWAY_QUEUE'), bay('lc-airborne', 'DEPARTED')],
  };
}

/** A Center-like Facility of one Position of role CTR (`positionId`), with a departures and a coordination Bay. */
export function centerFacility(facilityId, positionId, displayOrder) {
  const lower = positionId.toLowerCase();
  return {
    facility: facilityId, displayOrder, positions: [positionId],
    positionClasses: { [positionId]: 'CIVIL_ATC' }, positionRoles: { [positionId]: 'CTR' }, positionLetters: {},
    consolidation: {}, handBack: {}, positionRadars: { [positionId]: [] }, hiddenBlocks: {},
    bays: { [positionId]: [
      { bayId: `${lower}-departures`, rackIds: ['main'], impliesState: 'HANDED_OFF' },
      { bayId: `${lower}-coordination`, rackIds: ['main'], view: 'coordination' },
    ] },
    dataOnly: false, aitAuthorized: false,
  };
}

// ── a second carrier and a second tactical Facility, copied from the shipped files under new ids (DES-ROLES §7) ──

const SHIPPED = new URL('../../config/', import.meta.url);
const shipped = (name) => JSON.parse(fs.readFileSync(new URL(name, SHIPPED), 'utf8'));

/** Every Position id key and value of `v` renamed by `rename` (ids only: role names and other strings pass through). */
function _renameIds(v, ids, rename) {
  if (Array.isArray(v)) return v.map(x => _renameIds(x, ids, rename));
  if (typeof v === 'string') return ids.has(v) ? rename(v) : v;
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [ids.has(k) ? rename(k) : k, _renameIds(x, ids, rename)]));
  }
  return v;
}

/** A shipped facility file under `facilityId`, its Positions `<prefix>_<id>`, its Bays `<prefix>-<bayId>`; no topology to other Facilities. */
function _copyOf(fileName, prefix, facilityId, displayOrder) {
  const src = shipped(fileName);
  const ids = new Set(src.positions);
  const rename = (id) => `${prefix}_${id}`;
  const out = _renameIds(src, ids, rename);
  out.facility = facilityId;
  out.displayOrder = displayOrder;
  // a role's name is often its Position's id (CV_MARSHAL): the roles are the source's, keyed by the new ids
  out.positionRoles = Object.fromEntries(Object.entries(src.positionRoles).map(([id, role]) => [rename(id), role]));
  for (const bays of Object.values(out.bays)) for (const bay of bays) bay.bayId = `${prefix.toLowerCase()}-${bay.bayId}`;
  delete out.arrivalFrom; delete out.departureHandoff; delete out.tofiPartners;
  return out;
}

/**
 * The shipped carrier Facility as `facilityId` (`<prefix>_CV_MARSHAL`, `<prefix>_CV_APP1`, ...), on hull `hullId`: its
 * radars and frequency owner name that hull. `arrivalFrom` is `{ <prefix>_CV_MARSHAL: ['CTR'] }`.
 */
export function carrierFacility(prefix, facilityId, displayOrder, hullId) {
  const out = _copyOf('efsp-facility-carrier.json', prefix, facilityId, displayOrder);
  const swapHull = (s) => s.replace(/^CVN-72(?=\/|$)/, hullId);
  out.frequencyOwners = [hullId];
  for (const [k, list] of Object.entries(out.positionServices)) if (Array.isArray(list)) out.positionServices[k] = list.map(swapHull);
  for (const list of Object.values(out.positionRadars)) for (const r of list) if (r.hull) r.hull = hullId;
  out.arrivalFrom = { [`${prefix}_CV_MARSHAL`]: ['CTR'] };
  return out;
}

/** The shipped tactical Facility as `facilityId` (`<prefix>_TAC_C2`, `<prefix>_AIC`, ...). */
export function tacticalFacility(prefix, facilityId, displayOrder) {
  return _copyOf('efsp-facility-tactical.json', prefix, facilityId, displayOrder);
}

/** A second hull like the shipped one: `hullId` on DCS unit `unitName`, bound to `facility`. */
export function secondHull(hullId, unitName, facility) {
  const [base] = shipped('efsp-carriers.json').hulls;
  return { ...base, hullId, label: hullId, facility, match: { unitName, type: base.match.type, coalition: 'own' } };
}

/** Writes efsp-carriers.json in `dir`: the shipped hulls plus `extra`; returns the path (CRCSYNC_EFSP_CARRIERS_PATH). */
export function writeCarriers(dir, extra = [], { replace = false } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'efsp-carriers.json');
  const hulls = replace ? extra : [...shipped('efsp-carriers.json').hulls, ...extra];
  fs.writeFileSync(file, JSON.stringify({ hulls }));
  return file;
}
