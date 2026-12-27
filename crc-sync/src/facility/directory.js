'use strict';

// The facility directory (STATE-MODEL-PLAN-S2 Task 3): every question the flight machines (through Task 8's lookups)
// and the runtime ask the facility files, answered from the loaded, valid files only. Pure. Unknown -> null, [] or
// false, never a guess, and never a first match: a question with several answers answers a list.
//
// A runway end is `<field>/<end>` (LTAG/05), as the machines name it. Answers are copies: a caller cannot change a file.
// Members:
//  facilityIds() in displayOrder · facilityOf(pos) · isPosition(pos) · roleOf(pos) · positionsWithRole(role, facilityId?)
//  (every Facility when none is given, in displayOrder then file order) · positionsOf(facilityId) · sectionsOf(pos) (the
//  file's list) · consolidationOf(pos) · transfersFrom(pos) · outboundOf(pos) / inboundOf(pos) (the halves, S2) ·
//  fieldIds() · fieldsOfFacility(facilityId) (Task 7's `flow`) · endsOfField(field) (every end, runways in file order,
//  each runway's ends sorted; Task 8's daylight and onRunway) · fieldOf(end) · runwayEnds(end) (every end of the same pavement, Q27) · fieldsOf(pos) (Q16) · towered(field)
//  (null: not a field) · runwayOwner(field) / movementAreaOwner(field) (null when untowered, Q17) · releaseOwner(end) (the
//  `to` of the one release route from the field's runway owner, Q19) · luawRules(end) · endGeometry(end) ·
//  glidepathOf(end) (the published glidepath { angleDeg, tchFt }, or null: the APM, S4 Task 16) ·
//  approachesOf(end) (the instrument approaches to it, best first, the PAR last; the weather page) ·
//  parOf(end) (the end's PAR { tdzeFt, tchFt, dhFt, angleDeg }, or null: ADR 0190) · parEndsOf(field) (its ends with a
//  PAR, in endsOfField order) ·
//  fieldLayout(field) (its runways with width and ends, and its taxiways: the runway safety logic, S4 Task 12) ·
//  mayCreate(pos) · mayFile(pos) (DES-STEREO §5) · planFieldsOf(facilityId) (Q21) · kept(facilityId) (the kept keys, shaped
//  as today's modules read them) · calmWindEnd(field) (the end named by facility directive, 3-5-1 a, or null) ·
//  windUseOf(end) (how the end is used when the wind picks it: ARRIVALS, DEPARTURES, or BOTH when the file names none) ·
//  atisObservationMin(field) (the routine observation interval, 60 when the file names none; null: not a field)
// The radar picture's and the alerts' (the kept keys): positionClassOf(pos) (guide §4.1's class, null: none) ·
//  radarSelectorsOf(pos) (docs/adr/0043; [] for a Position with no scope) · radarSites() (every Facility's long-range
//  radars, `{ facilityId, id, name, lat, lon, elevM }`) · modeCIntruderOf(facilityId) (docs/adr/0118, the
//  terminal default where the file names none) · positionLetters() / airportSurfacePositions() (every Facility's, by id:
//  the EFSP snapshot, docs/adr/0088, H162)
// The station frequencies' (docs/adr/0171; the values are the SOT's, frequencies/service-frequencies.js): frequencyOwnersOf(facilityId)
//  · positionServicesOf(facilityId) ({ <Position>: [key] }) · sfaOf(facilityId) (the file's singleFrequencyApproach, null: none)
// The ships' are in directory-ships.js.
// A Center's sectors' (schema-combines.js): combinesWith(facilityId) (null: any Positions may be held together) · planPickupOf(facilityId) (null: none named)

const { shipQuestions } = require('./directory-ships.js');
const { OPTIONAL_KEPT, REQUIRED_KEPT, MCI_DEFAULT, planFieldsOf: filePlanFields } = require('./schema-kept.js');

const KEPT_KEYS = Object.freeze(['facility', 'displayOrder', 'positions', 'positionRoles', 'consolidation',
  ...Object.keys(REQUIRED_KEPT), ...OPTIONAL_KEPT]);
// The ATIS's routine observation when a field names none: hourly, the FAA/USAF practice (DES-V26 §7.3, human).
const ATIS_OBSERVATION_MIN = 60;
const copy = (v) => (v === undefined ? undefined : structuredClone(v));
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/** Every end of a checked file, `<field>/<end>` -> { fieldId, pavement: [every end of its runway], end }. */
function endsOf(config) {
  const out = new Map();
  for (const [fieldId, field] of Object.entries(config.fields)) {
    for (const runway of field.runways) {
      const names = Object.keys(runway.ends).sort().map(e => `${fieldId}/${e}`);
      for (const e of Object.keys(runway.ends)) out.set(`${fieldId}/${e}`, { fieldId, pavement: names, end: runway.ends[e] });
    }
  }
  return out;
}

/**
 * @param {Array<{config: object}>} files  the valid facility files (load.js's Facility objects, or `{ config }`)
 */
function createDirectory(files) {
  const configs = [...files].map(f => f.config).sort((a, b) => a.displayOrder - b.displayOrder);
  const byId = new Map(configs.map(c => [c.facility, c]));
  const facilityAt = new Map();
  const fieldAt = new Map(); // field id -> { config, field }
  const endAt = new Map();
  for (const c of configs) {
    for (const p of c.positions) facilityAt.set(p, c);
    for (const [id, field] of Object.entries(c.fields)) fieldAt.set(id, { config: c, field });
    for (const [end, entry] of endsOf(c)) endAt.set(end, entry);
  }

  const configOf = (pos) => facilityAt.get(pos) ?? null;
  const isPosition = (pos) => typeof pos === 'string' && facilityAt.has(pos);
  const roleOf = (pos) => (isPosition(pos) ? configOf(pos).positionRoles[pos] : null);
  const fieldEntry = (id) => fieldAt.get(id) ?? null;
  const towered = (id) => (fieldAt.has(id) ? fieldEntry(id).field.towered : null);
  const surfaceOwner = (id, key) => (towered(id) === true ? fieldEntry(id).field.surface[key] : null);

  function positionsWithRole(role, facilityId) {
    const from = facilityId === undefined ? configs : [byId.get(facilityId)].filter(Boolean);
    return from.flatMap(c => c.positions.filter(p => c.positionRoles[p] === role));
  }

  function releaseOwner(end) {
    const entry = endAt.get(end);
    const owner = entry ? surfaceOwner(entry.fieldId, 'runways') : null;
    if (owner === null) return null;
    const route = fieldEntry(entry.fieldId).config.transfers.find(r => r.from === owner && r.release === true);
    return route ? route.to : null;
  }

  function endGeometry(end) {
    const entry = endAt.get(end);
    if (!entry) return null;
    const { threshold, headingTrue, fafNm } = entry.end;
    return { threshold: { lat: threshold.lat, lon: threshold.lon }, headingTrue, fafNm };
  }

  /** `{ <facilityId>: <the file's key>, … }` over every Facility, each `fallback` where its file has none. */
  const perFacility = (key, fallback) => Object.fromEntries(configs.map(c => [c.facility, copy(c[key]) ?? fallback()]));
  const ofFacility = (facilityId, key, fallback) => (byId.has(facilityId) ? copy(byId.get(facilityId)[key]) ?? fallback() : fallback());

  function modeCIntruderOf(facilityId) {
    const mci = (byId.get(facilityId) || {}).modeCIntruder || MCI_DEFAULT;
    return { baseAltitudeFt: mci.baseAltitudeFt, reference: mci.reference, highTerrainAglFt: mci.highTerrainAglFt ?? null, inhibitedPositions: [...(mci.inhibitedPositions || [])] };
  }

  function kept(facilityId) {
    const c = byId.get(facilityId);
    if (!c) return null;
    return Object.fromEntries(KEPT_KEYS.filter(k => own(c, k)).map(k => [k, copy(c[k])]));
  }

  return {
    facilityIds: () => configs.map(c => c.facility),
    facilityOf: (pos) => (isPosition(pos) ? configOf(pos).facility : null),
    isPosition,
    roleOf,
    positionsWithRole,
    positionsOf: (facilityId) => (byId.has(facilityId) ? [...byId.get(facilityId).positions] : []),
    sectionsOf: (pos) => (isPosition(pos) ? copy(configOf(pos).sections[pos]) : []),
    consolidationOf: (pos) => (isPosition(pos) ? [...(configOf(pos).consolidation[pos] ?? [])] : []),
    transfersFrom: (pos) => (isPosition(pos) ? configOf(pos).transfers.filter(r => r.from === pos).map(copy) : []),
    outboundOf: (pos) => (isPosition(pos) ? copy(configOf(pos).outbound[pos]) ?? null : null),
    inboundOf: (pos) => (isPosition(pos) ? copy(configOf(pos).inbound[pos]) ?? null : null),
    fieldIds: () => [...fieldAt.keys()],
    glidepathOf: (end) => copy(endAt.get(end)?.end.glidepath) ?? null,
    approachesOf: (end) => {
      const e = endAt.get(end)?.end;
      return e ? [...(e.approaches ?? []), ...(own(e, 'par') ? ['PA'] : [])] : [];
    },
    parOf: (end) => copy(endAt.get(end)?.end.par) ?? null,
    parEndsOf: (field) => (fieldAt.has(field)
      ? fieldEntry(field).field.runways.flatMap(r => Object.keys(r.ends).sort().filter(e => own(r.ends[e], 'par')).map(e => `${field}/${e}`)) : []),
    fieldLayout: (id) => (fieldAt.has(id)
      ? { runways: copy(fieldEntry(id).field.runways), taxiways: copy(fieldEntry(id).field.taxiways) ?? [] } : null),
    fieldsOfFacility: (facilityId) => (byId.has(facilityId) ? Object.keys(byId.get(facilityId).fields) : []),
    endsOfField: (field) => (fieldAt.has(field)
      ? fieldEntry(field).field.runways.flatMap(r => Object.keys(r.ends).sort().map(e => `${field}/${e}`)) : []),
    fieldOf: (end) => endAt.get(end)?.fieldId ?? null,
    runwayEnds: (end) => [...(endAt.get(end)?.pavement ?? [])],
    fieldsOf: (pos) => (isPosition(pos) ? Object.entries(configOf(pos).fields).filter(([, f]) => f.positions.includes(pos)).map(([id]) => id) : []),
    towered,
    runwayOwner: (field) => surfaceOwner(field, 'runways'),
    movementAreaOwner: (field) => surfaceOwner(field, 'movementArea'),
    releaseOwner,
    luawRules: (end) => copy(endAt.get(end)?.end.luaw) ?? null,
    endGeometry,
    mayCreate: (pos) => isPosition(pos) && configOf(pos).create.includes(pos),
    mayFile: (pos) => isPosition(pos) && configOf(pos).file.includes(pos),
    calmWindEnd: (field) => (fieldAt.has(field) && own(fieldEntry(field).field, 'calmWindEnd') ? `${field}/${fieldEntry(field).field.calmWindEnd}` : null),
    windUseOf: (end) => (endAt.has(end) ? endAt.get(end).end.windUse ?? 'BOTH' : null),
    atisObservationMin: (field) => (fieldAt.has(field) ? fieldEntry(field).field.atisObservationMin ?? ATIS_OBSERVATION_MIN : null),
    planFieldsOf: (facilityId) => (byId.has(facilityId) ? filePlanFields(byId.get(facilityId)) : []),
    ...shipQuestions(configs),
    kept,
    positionClassOf: (pos) => (isPosition(pos) ? configOf(pos).positionClasses?.[pos] ?? null : null),
    radarSelectorsOf: (pos) => (isPosition(pos) ? copy(configOf(pos).positionRadars?.[pos]) ?? [] : []),
    radarSites: () => configs.flatMap(c => (c.radarSites ?? []).map(s => ({ facilityId: c.facility, ...s }))),
    modeCIntruderOf,
    combinesWith: (facilityId) => ofFacility(facilityId, 'combinesWith', () => null),
    planPickupOf: (facilityId) => ofFacility(facilityId, 'planPickup', () => null),
    positionLetters: () => perFacility('positionLetters', () => ({})),
    airportSurfacePositions: () => perFacility('airportSurfacePositions', () => []),
    frequencyOwnersOf: (facilityId) => ofFacility(facilityId, 'frequencyOwners', () => []),
    positionServicesOf: (facilityId) => ofFacility(facilityId, 'positionServices', () => ({})),
    sfaOf: (facilityId) => ofFacility(facilityId, 'singleFrequencyApproach', () => null),
  };
}

module.exports = { createDirectory };
