'use strict';

// The kept keys of a facility file (STATE-MODEL-PLAN-S2 S1, Task 3): the keys the kept modules read (frequency-config,
// position-coverage, the radar picture, the scope letters, plan posting), with the checks they had in
// src/efsp/facility-schema.js, facility-schema-plans.js and frequency-config.js, copied (the old files stay until Task 15).
// Pure. Every problem is `<key>: <reason>`.
//
//  positionClasses (required): every Position's doctrinal class (docs/adr/0020, 0025), a string.
//  positionLetters (required): the one to three characters A-Z or 0-9 a scope draws on a contact the Position owns (docs/adr/0088);
//    every Position has one. One that begins with a digit is a sector's number (sector-names.js).
//  positionRadars (required): the radars each Position works through, as selectors (docs/adr/0042, 0043); shape only,
//    an airfield the theater lacks only warns where the selectors resolve.
//  radarSites (optional): the Facility's long-range radars, `[{ id, name, lat, lon, elevM }]`, approximate places on or off
//    the map; the selector `{ kind: 'enroute' }` is the Position's own Facility's sites. An id is one site's across the files
//    (checks.js).
//  airportSurfacePositions (optional): the Positions whose scope draws the airport surface (H162). Since Q16 it must be
//    exactly the fields' surface owners (absent = none), until stage 4 drops it.
//  frequencyOwners, positionServices (optional): who works which station frequency (docs/adr/0171); the values are the
//    SOT's. `_comment` inside positionServices is skipped, as frequency-config.js does.
//  singleFrequencyApproach (optional): `{ pool: { servicePrefix, uses } }` (docs/adr/0117, 0171; JO 7610.14A 7-1-5 b, c).
//    Its `jurisdiction` is the old format's (schema.js refuses it first).
//  modeCIntruder (optional): `{ baseAltitudeFt, reference, highTerrainAglFt?, inhibitedPositions? }` (docs/adr/0118;
//    JO 7210.3 12-6-12 b, 8-2-5 b).
//  planFields, planPostLeadMin, planPurgeMin (optional): ADR 0175 §1 / DES-V26 §3.1-3.2. planFields absent: every towered
//    field of the file (Q21, directory.planFieldsOf).

const REQUIRED = Object.freeze({ positionClasses: 'object', positionLetters: 'object', positionRadars: 'object' });
const OPTIONAL = Object.freeze(['radarSites', 'airportSurfacePositions', 'frequencyOwners', 'positionServices', 'singleFrequencyApproach',
  'modeCIntruder', 'planFields', 'planPostLeadMin', 'planPurgeMin', 'combinesWith', 'planPickup']);

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const COMMENT = '_comment';

function checkPerPosition(c, key, has, what) {
  for (const positionId of Object.keys(c[key])) if (!c.positions.includes(positionId)) return `${key}: names unknown Position ${positionId}`;
  for (const positionId of c.positions) if (!has(c[key], positionId)) return `${key}: no ${what} for Position ${positionId}`;
  return null;
}

function checkClassesAndLetters(c) {
  const classes = checkPerPosition(c, 'positionClasses', (o, p) => typeof o[p] === 'string' && o[p] !== '', 'class');
  if (classes) return classes;
  const letters = checkPerPosition(c, 'positionLetters', own, 'letter');
  if (letters) return letters;
  for (const [positionId, letter] of Object.entries(c.positionLetters)) {
    if (typeof letter !== 'string' || !/^[A-Z0-9]{1,3}$/.test(letter)) return `positionLetters.${positionId}: must be one to three characters A-Z or 0-9`;
  }
  return null;
}

// `datalink` is not a radar: it grants the datalink feed (docs/adr/0059).
const RADAR_KINDS = new Set(['airport', 'surface', 'approach', 'enroute', 'awacs', 'fighter', 'carrier', 'datalink']);

/** A radar selector's problem, or null (copied from facility-schema.js validateRadarSelector). */
function radarSelectorProblem(s) {
  if (!isPlainObject(s)) return 'a selector must be an object';
  if (!RADAR_KINDS.has(s.kind)) return `unknown radar kind ${JSON.stringify(s.kind)} (one of ${[...RADAR_KINDS].join(', ')})`;
  if (s.airport !== undefined && typeof s.airport !== 'string') return 'airport must be an ICAO/name string, or "*"';
  if (s.coalition !== undefined && s.coalition !== 'own' && s.coalition !== 'any') return 'coalition must be "own" or "any"';
  if (s.radar !== undefined && (s.kind !== 'carrier' || (s.radar !== 'search' && s.radar !== 'approach'))) {
    return 'radar ("search" or "approach") applies to a carrier selector only';
  }
  if (s.hull !== undefined && (s.kind !== 'carrier' || typeof s.hull !== 'string')) return 'hull (a hull id string) applies to a carrier selector only';
  if (s.airport && ['enroute', 'awacs', 'fighter', 'datalink'].includes(s.kind)) return `${s.kind} cannot match an airport selector`;
  return null;
}

function checkRadars(c) {
  for (const [positionId, selectors] of Object.entries(c.positionRadars)) {
    if (!c.positions.includes(positionId)) return `positionRadars: names unknown Position ${positionId}`;
    if (!Array.isArray(selectors)) return `positionRadars.${positionId}: must be a list of selectors`;
    for (const s of selectors) {
      const problem = radarSelectorProblem(s);
      if (problem) return `positionRadars.${positionId}: ${problem}`;
    }
  }
  return null;
}

const SITE_ID = /^[A-Z0-9][A-Z0-9-]{1,15}$/;
const within = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
/** What each key of a radar site is. */
const SITE_KEYS = Object.freeze({
  id: [(v) => typeof v === 'string' && SITE_ID.test(v), '2 to 16 characters of A-Z, 0-9, -'],
  name: [(v) => typeof v === 'string' && v.trim() !== '', 'text'],
  lat: [(v) => within(v, -90, 90), 'degrees from -90 to 90'],
  lon: [(v) => within(v, -180, 180), 'degrees from -180 to 180'],
  elevM: [(v) => within(v, -500, 9000), 'metres from -500 to 9000'],
});

function checkRadarSites(sites) {
  if (sites === undefined) return null;
  if (!Array.isArray(sites)) return 'radarSites: must be a list of { id, name, lat, lon, elevM }';
  const seen = new Set();
  for (const [i, site] of sites.entries()) {
    const at = `radarSites[${i}]`;
    if (!isPlainObject(site)) return `${at}: must be { id, name, lat, lon, elevM }`;
    const stray = Object.keys(site).find(k => !own(SITE_KEYS, k));
    if (stray) return `${at}: unknown key ${stray}`;
    for (const [key, [fits, what]] of Object.entries(SITE_KEYS)) if (!fits(site[key])) return `${at}.${key}: must be ${what}`;
    if (seen.has(site.id)) return `${at}.id: ${site.id} is named twice`;
    seen.add(site.id);
  }
  return null;
}

function checkSurfacePositions(c, surfaceOwners) {
  const list = c.airportSurfacePositions ?? [];
  if (!Array.isArray(list) || list.some(p => typeof p !== 'string') || new Set(list).size !== list.length) {
    return 'airportSurfacePositions: must be a list of unique Position ids';
  }
  const want = [...new Set(surfaceOwners)];
  if (list.length !== want.length || !want.every(p => list.includes(p))) {
    return `airportSurfacePositions: must be the fields' surface owners (${want.join(', ')}), not (${list.join(', ')}) (Q16)`;
  }
  return null;
}

// Frequencies (copied from frequency-config.js, without the SFA Bay: Bays are gone).
const OWNER = /^[A-Z0-9-]{2,12}$/;
const KEY = /^([A-Z0-9-]{2,12})\/([A-Z0-9-]{1,12})$/;
const PREFIX = /^([A-Z0-9-]{2,12})\/([A-Z0-9-]{0,11})$/;
const NUMBER = /^[1-9][0-9]*$/;
// What each pool frequency is for (docs/adr/0117): ROTATION is JO 7610.14A 7-1-5 c's; INITIAL_CONTACT and SPARE are ours.
const SFA_USES = Object.freeze(['ROTATION', 'INITIAL_CONTACT', 'SPARE']);
const SFA_MIN_POOL = 5; // JO 7610.14A 7-1-5 b: "at least five discrete ultra-high frequency (UHF) frequencies"
const SFA_ROTATION_COUNT = 3; // 7-1-5 c: "the rotation of three frequencies between himself and the GCA controller"
// UHF, [SOURCE-DEFINED]: guide §4.7 says "UHF", the squadron's pool lives in 225.000 to 399.975 (sfa-frequencies.js).
const SFA_MIN_MHZ = 225;
const SFA_MAX_MHZ = 399.975;

function checkFrequencies(c) {
  const owners = c.frequencyOwners ?? [];
  if (!Array.isArray(owners) || owners.some(o => typeof o !== 'string' || !OWNER.test(o)) || new Set(owners).size !== owners.length) {
    return 'frequencyOwners: must be a list of unique owners (2 to 12 characters of A-Z, 0-9, -)';
  }
  const services = c.positionServices ?? {};
  if (!isPlainObject(services)) return 'positionServices: must be { <Position>: [<owner>/<service>, ...] }';
  for (const [positionId, keys] of Object.entries(services).filter(([k]) => k !== COMMENT)) {
    if (!c.positions.includes(positionId)) return `positionServices: names unknown Position ${positionId}`;
    if (!Array.isArray(keys) || new Set(keys).size !== keys.length) return `positionServices.${positionId}: must be a list of unique <owner>/<service> keys`;
    for (const key of keys) {
      const m = typeof key === 'string' ? KEY.exec(key) : null;
      if (!m) return `positionServices.${positionId}: ${JSON.stringify(key)} is not <owner>/<service>`;
      if (!owners.includes(m[1])) return `positionServices.${positionId}: ${key} is not one of this Facility's frequencyOwners`;
    }
  }
  return c.singleFrequencyApproach === undefined ? null : checkSfa(c.singleFrequencyApproach, owners);
}

function checkSfa(sfa, owners) {
  if (!isPlainObject(sfa)) return 'singleFrequencyApproach: must be { pool }';
  const stray = Object.keys(sfa).find(k => k !== 'pool');
  if (stray) return `singleFrequencyApproach: unknown key ${stray}`;
  const pool = sfa.pool;
  const at = 'singleFrequencyApproach.pool';
  if (!isPlainObject(pool)) return `${at}: must be { servicePrefix, uses } (docs/adr/0171)`;
  const strayPool = Object.keys(pool).find(k => ![COMMENT, 'servicePrefix', 'uses'].includes(k));
  if (strayPool) return `${at}: unknown key ${strayPool}`;
  const m = typeof pool.servicePrefix === 'string' ? PREFIX.exec(pool.servicePrefix) : null;
  if (!m) return `${at}.servicePrefix: ${JSON.stringify(pool.servicePrefix)} must be <owner>/<service start>`;
  if (!owners.includes(m[1])) return `${at}.servicePrefix: ${m[1]} is not one of this Facility's frequencyOwners`;
  if (!isPlainObject(pool.uses)) return `${at}.uses: must be { <n>: use }`;
  const uses = Object.entries(pool.uses);
  for (const [n, use] of uses) {
    if (!NUMBER.test(n)) return `${at}.uses: key ${n} is not a number from 1`;
    if (!SFA_USES.includes(use)) return `${at}.uses.${n}: must be one of ${SFA_USES.join(', ')}`;
  }
  if (uses.length < SFA_MIN_POOL) return `${at}: needs at least ${SFA_MIN_POOL} frequencies (JO 7610.14A 7-1-5 b), has ${uses.length}`;
  const rotating = uses.filter(([, use]) => use === 'ROTATION').length;
  if (rotating !== SFA_ROTATION_COUNT) return `${at}: marks ${rotating} frequencies ROTATION; JO 7610.14A 7-1-5 c rotates ${SFA_ROTATION_COUNT}`;
  return null;
}

// The Mode C Intruder setting (docs/adr/0118; JO 7210.3 12-6-12 b STARS: ground to 500 ft AGL; 8-2-5 b ERAM: ground to
// 5,000 ft MSL, 1,500 AGL where the ground is higher; 12-6-12 d: inhibited per position).
const MCI_KEYS = Object.freeze(['baseAltitudeFt', 'reference', 'highTerrainAglFt', 'inhibitedPositions']);
const MCI_REFERENCES = Object.freeze(['AGL', 'MSL']);
/** The terminal setting (STARS, JO 7210.3 12-6-12 b) for a Facility whose file has no `modeCIntruder` (docs/adr/0118). */
const MCI_DEFAULT = Object.freeze({ baseAltitudeFt: 500, reference: 'AGL', highTerrainAglFt: null, inhibitedPositions: Object.freeze([]) });

function checkModeCIntruder(mci, positions) {
  if (mci === undefined) return null;
  if (!isPlainObject(mci)) return 'modeCIntruder: must be an object';
  const stray = Object.keys(mci).find(k => !MCI_KEYS.includes(k));
  if (stray) return `modeCIntruder: unknown key ${stray}`;
  if (!MCI_REFERENCES.includes(mci.reference)) return `modeCIntruder.reference: must be one of ${MCI_REFERENCES.join(', ')}`;
  const max = mci.reference === 'AGL' ? 500 : 5000;
  if (!Number.isFinite(mci.baseAltitudeFt) || mci.baseAltitudeFt < 0 || mci.baseAltitudeFt > max) {
    return `modeCIntruder.baseAltitudeFt: must be a number from 0 to ${max} ft ${mci.reference} (JO 7210.3 ${mci.reference === 'AGL' ? '12-6-12 b' : '8-2-5 b'})`;
  }
  if (mci.highTerrainAglFt !== undefined && mci.highTerrainAglFt !== null) {
    if (mci.reference !== 'MSL') return 'modeCIntruder.highTerrainAglFt: applies only to an MSL base altitude (JO 7210.3 8-2-5 b)';
    if (!Number.isFinite(mci.highTerrainAglFt) || mci.highTerrainAglFt < 0) return 'modeCIntruder.highTerrainAglFt: must be a number of feet';
  }
  if (mci.inhibitedPositions !== undefined) {
    if (!Array.isArray(mci.inhibitedPositions)) return 'modeCIntruder.inhibitedPositions: must be a list of Positions';
    for (const p of mci.inhibitedPositions) if (!positions.includes(p)) return `modeCIntruder.inhibitedPositions: names unknown Position ${p}`;
  }
  return null;
}

// Plan keys (copied from facility-schema-plans.js). Upper case, as the SOT stores depAerodrome.
const CATCH_ALL = '*';
const PLAN_FIELD = /^[A-Z0-9][A-Z0-9 _-]{0,31}$/;

function checkPlanKeys(c) {
  if (c.planFields !== undefined) {
    if (!Array.isArray(c.planFields)) return 'planFields: must be a list of ICAO codes, ship names or "*"';
    const seen = new Set();
    for (const field of c.planFields) {
      if (field !== CATCH_ALL && !(typeof field === 'string' && PLAN_FIELD.test(field))) {
        return `planFields: ${JSON.stringify(field)} is not a field: an ICAO code or a ship name in upper case, at most 32 characters, or "*"`;
      }
      if (seen.has(field)) return `planFields: names ${JSON.stringify(field)} twice`;
      seen.add(field);
    }
  }
  for (const key of ['planPostLeadMin', 'planPurgeMin']) {
    const v = c[key];
    if (v !== undefined && !(Number.isInteger(v) && v >= 1 && v <= 1440)) return `${key}: must be a whole number of minutes, 1 to 1440`;
  }
  return null;
}

/** The fields a checked file receives plans for: its planFields, else every towered field (Q21), "*" included. */
function planFieldsOf(c) {
  if (own(c, 'planFields')) return [...c.planFields];
  return Object.entries(c.fields).filter(([, f]) => f.towered === true).map(([id]) => id);
}

/**
 * @param {object} c  a facility file whose required keys have their types and whose positions are checked
 * @param {{ surfaceOwners: string[] }} fields  every field's surface owners (schema-fields.js)
 * @returns {string|null}
 */
function checkKept(c, { surfaceOwners }) {
  return checkClassesAndLetters(c) || checkRadars(c) || checkRadarSites(c.radarSites) || checkSurfacePositions(c, surfaceOwners) || checkFrequencies(c)
    || checkModeCIntruder(c.modeCIntruder, c.positions) || checkPlanKeys(c);
}

module.exports = { REQUIRED_KEPT: REQUIRED, OPTIONAL_KEPT: OPTIONAL, CATCH_ALL, checkKept, planFieldsOf, SFA_USES, SFA_MIN_MHZ, SFA_MAX_MHZ, MCI_DEFAULT };
