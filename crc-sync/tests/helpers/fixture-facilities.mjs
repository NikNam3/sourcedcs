// Facility files a test writes into the facility directory (CRCSYNC_EFSP_FACILITY_DIR, docs/adr/0172): a Facility
// that exists only there, with Incirlik's ground roles under new ids.
//
//   writeFacility(paths.file('facilities'), testfield({ arrivalFrom: { TF_LC: ['CTR'] } }));
//   for (const f of generatedFacilities(12)) writeFacility(dir, f);
//   generatedFacilities(50, { orders: seededShuffle(range(10, 60), seededRandom(7)) });
//   const s = await walkToDeparted(w, 'GEN1', 'G1', 'GEN1'); await handOffAndDrop(w, 'GEN1', 'G1_LC', s);
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { act, mustAct, lapseNlaGuard, DEPARTURE_FLIGHT_DATA } from './efsp-scenario.mjs';

const GROUND_ROLES = { OPS: 'OPS', CD: 'CD', GC: 'GC', LC: 'LC' };
const GROUND_LETTERS = { OPS: 'O', CD: 'D', GC: 'G', LC: 'T' };
const GROUND_CLASSES = { OPS: 'BASOPS', CD: 'MILITARY_ATC', GC: 'MILITARY_ATC', LC: 'MILITARY_ATC' };

/** A complete facility file with OPS, CD, GC and LC as `<prefix>_OPS`, ... */
export function groundFacility(prefix, facilityId, displayOrder) {
  const roles = Object.fromEntries(Object.keys(GROUND_ROLES).map(r => [`${prefix}_${r}`, GROUND_ROLES[r]]));
  const ids = Object.keys(roles);
  return {
    facility: facilityId, displayOrder, positions: ids,
    positionClasses: Object.fromEntries(ids.map(id => [id, GROUND_CLASSES[roles[id]]])),
    positionRoles: roles, positionLetters: Object.fromEntries(ids.map(id => [id, GROUND_LETTERS[roles[id]]])), consolidation: {}, handBack: {},
    positionRadars: Object.fromEntries(ids.map(id => [id, []])), hiddenBlocks: {},
    bays: Object.fromEntries(ids.map(id => [id, [{ bayId: `${id.toLowerCase()}-bay`, rackIds: ['r1'] }]])),
    dataOnly: false, aitAuthorized: false,
  };
}

/** TESTFIELD (displayOrder 5): TF_OPS, TF_CD, TF_GC, TF_LC; `overrides` replaces top-level keys. */
export function testfield(overrides = {}) {
  return { ...groundFacility('TF', 'TESTFIELD', 5), ...overrides };
}

/**
 * `n` Facilities GEN1..GENn, Positions G<i>_OPS ... G<i>_LC; displayOrder `orders[i - 1]` (default 10 + i).
 * @param {number} n
 * @param {{orders?: number[]}} [opts]
 */
export function generatedFacilities(n, { orders } = {}) {
  if (orders && orders.length !== n) throw new Error(`generatedFacilities: ${orders.length} orders for ${n} Facilities`);
  return Array.from({ length: n }, (_, k) => groundFacility(`G${k + 1}`, `GEN${k + 1}`, orders ? orders[k] : 10 + k + 1));
}

/**
 * Writes `config` as efsp-facility-<name>.json in `dir` (made if missing); returns the path. `name` defaults to the
 * Facility id, lower-cased: a file's name is not its Facility (docs/adr/0172), so a test may pass any other.
 */
export function writeFacility(dir, config, { name = config.facility.toLowerCase() } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `efsp-facility-${name}.json`);
  fs.writeFileSync(file, JSON.stringify(config));
  return file;
}

// ── seeded order: a test's "random" is a seed it prints ──

/** A seeded PRNG in [0, 1) (mulberry32). */
export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A copy of `list` in a seeded order (Fisher-Yates over `random`). */
export function seededShuffle(list, random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** `hexLength` lower-case hex characters from `random`. */
export function seededHex(random, hexLength = 12) {
  return Array.from({ length: hexLength }, () => Math.floor(random() * 16).toString(16)).join('');
}

// ── the departure walk by NLA, and the cross-Facility handoff it ends in (DES-ROLES §4.6, §7) ──

/**
 * OPS creates a departure; every press is an NLA press by the Strip's owner, until it is DEPARTED at `<prefix>_LC`.
 * `w` is `{ efsp, c, wallClock }` (crew from efsp-scenario.mjs); `prefix` null walks the shipped Incirlik ids.
 */
export async function walkToDeparted(w, facilityId, prefix, callsign) {
  const id = (role) => (prefix ? `${prefix}_${role}` : role);
  let s = mustAct(w.efsp, w.c[id('OPS')], id('OPS'), null, {
    kind: 'CreateStrip', bayId: prefix ? `${prefix.toLowerCase()}-ops-proposed` : 'ops-proposed', rackId: 'main', stripType: 'DEPARTURE',
    flightData: { ...DEPARTURE_FLIGHT_DATA, callsign },
  });
  const owners = [s.ownerPositionId];
  for (let i = 0; i < 12 && s.state !== 'DEPARTED'; i++) {
    await lapseNlaGuard(w.wallClock);
    const ack = act(w.efsp, w.c[s.ownerPositionId], s.ownerPositionId, s, { kind: 'InvokeNla' });
    assert.equal(ack.ok, true, `InvokeNla from ${s.state}: ${JSON.stringify(ack)}`);
    w.lastAck = ack; // the DEPARTED press's, once the walk ends
    s = ack.strip;
    if (owners[owners.length - 1] !== s.ownerPositionId) owners.push(s.ownerPositionId);
  }
  assert.equal(s.state, 'DEPARTED', `${callsign} reached DEPARTED`);
  assert.deepEqual(owners, ['OPS', 'CD', 'GC', 'LC'].map(id), `${callsign}: OPS → CD → GC → LC`);
  assert.equal(s.facilityId || facilityId, facilityId);
  return s;
}

const stripAt = (w, facilityId, stripId) => w.efsp.boardStoreFor(facilityId).getStrip(stripId);

/** LC's DEPARTED press hands to `ctrFacility`/`ctr`: a proposed replica there, ACCEPT, CHECKED_IN, then LC drops its copy. */
export async function handOffAndDrop(w, facilityId, lc, strip, { ctrFacility = 'CENTER', ctr = 'CTR', toPositionId } = {}) {
  await lapseNlaGuard(w.wallClock);
  const ack = act(w.efsp, w.c[lc], lc, strip, { kind: 'InvokeNla', ...(toPositionId ? { toPositionId } : {}) });
  assert.equal(ack.ok, true, JSON.stringify(ack));
  assert.equal(ack.undoable, undefined, 'a cross-Facility HANDOFF is not undone (CANCEL is its way back)');
  const handed = ack.strip;
  assert.equal(handed.state, 'HANDED_OFF');
  assert.equal(handed.ownerPositionId, lc, 'the tower keeps its copy');
  assert.equal(handed.coordination.primitive, 'HANDOFF');
  assert.equal(handed.coordination.state, 'INITIATED');
  assert.equal(handed.coordination.peerFacilityId, ctrFacility);
  assert.equal(handed.coordination.peerPositionId, ctr);
  const replica = stripAt(w, ctrFacility, handed.coordination.peerStripId);
  assert.ok(replica, `a replica on ${ctrFacility}'s Board`);
  assert.equal(replica.ownerPositionId, ctr);
  assert.equal(replica.state, 'HANDED_OFF');
  assert.equal(replica.coordination.state, 'INITIATED');
  assert.equal(replica.flightDataId, strip.flightDataId, 'one flight data');

  const accepted = mustAct(w.efsp, w.c[ctr], ctr, replica, { kind: 'HANDOFF', action: 'ACCEPT' });
  assert.equal(accepted.coordination.state, 'ACTIVE');
  const checkedIn = mustAct(w.efsp, w.c[ctr], ctr, accepted, { kind: 'HANDOFF', action: 'CHECKED_IN' });
  assert.equal(checkedIn.coordination.control.holder, 'RECEIVING', `control at ${ctr}`);
  assert.equal(stripAt(w, facilityId, strip.stripId).coordination.state, 'ACTIVE', 'the tower\'s copy mirrors the ACCEPT');

  await lapseNlaGuard(w.wallClock);
  const dropped = mustAct(w.efsp, w.c[lc], lc, stripAt(w, facilityId, strip.stripId), { kind: 'InvokeNla' });
  assert.equal(dropped.state, 'DROPPED', 'the tower drops its copy (§4.6)');
  assert.notEqual(stripAt(w, ctrFacility, replica.stripId).state, 'DROPPED', `${ctr}'s Strip lives on`);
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

/**
 * A Center-like Facility of one Position of role CTR (`positionId`), with a departures and a coordination Bay.
 * `catchAll` gives it `planFields: ["*"]` (DES-V26 §3.1): for a fixture set that receives plans without the shipped
 * CENTER; beside the shipped CENTER (which names "*") a second "*" stops start-up.
 */
export function centerFacility(facilityId, positionId, displayOrder, { catchAll = false } = {}) {
  const lower = positionId.toLowerCase();
  return {
    facility: facilityId, displayOrder, ...(catchAll ? { planFields: ['*'] } : {}), positions: [positionId],
    positionClasses: { [positionId]: 'CIVIL_ATC' }, positionRoles: { [positionId]: 'CTR' }, positionLetters: { [positionId]: 'C' },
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

/**
 * The shipped Incirlik as another airfield `facilityId` (`<prefix>_OPS` ... `<prefix>_PAR`, Bays `<prefix>-<bayId>`) at
 * `icao`: its frequency owner, services, radars, runway inventory and SFA pool name `icao` instead of LTAG. Its AP hands
 * departures to CTR and takes CTR's arrivals, as Incirlik's does; nothing else names another Facility.
 */
export function airfieldFacility(prefix, facilityId, displayOrder, icao) {
  const out = JSON.parse(JSON.stringify(_copyOf('efsp-facility-incirlik.json', prefix, facilityId, displayOrder)).replace(/\bLTAG(?=\/|")/g, icao));
  out.departureHandoff = { [`${prefix}_AP`]: 'CTR' };
  out.arrivalFrom = { [`${prefix}_AP`]: ['CTR'] };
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
