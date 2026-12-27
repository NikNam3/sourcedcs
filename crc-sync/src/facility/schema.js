'use strict';

// The state-model facility file (STATE-MODEL-PLAN-S2 S1, Task 3; DES-STATE-MODEL §6.4; questions.md Q16-Q22): what one
// `efsp-facility-<name>.json` must say. Pure: files.js finds the files, load.js reads them, checks.js judges the set,
// this module judges one file. validateFacility answers the first problem as `<key>: <reason>`, or null.
//
// The human (2026-12-07, no coexistence): a file of the old format stops start-up with OLD_FORMAT, whatever else it
// holds, before any other check, so an old copy in the state dir says what it is.
//
// Keys (every key required unless listed optional below):
//  facility       the Facility id (FACILITY_ID), unique across the files; never taken from the file name (docs/adr/0172)
//  displayOrder   a positive integer, unique across the files: the order of facilityIds() and the client's tabs
//  positions      the Facility's Position ids, unique across every file (docs/adr/0132 §1)
//  positionRoles  every Position's role, one of authority/roles.js (docs/adr/0132 §2): rules name roles
//  sections       every Position's sections, in display order (DES §6.1, H198): `outbound` | `inbound` | `transit`, or
//                 `{ <section>: { groupBy } }` with groupBy `runwayEnd` (LC's departures by end; the only grouping Task 5
//                 builds: DES §6.1's AP-by-SFA-frequency waits for SFA, deleted in stage 2 by 1A). `[]`: the Position works no
//                 strips (OPS files flight plans, H303), so it makes, sends, takes and covers none and owns no surface;
//                 a ship's Position (`ships`) with `[]` may do all of it: its list is the aircraft at her (docs/adr/0220)
//  create         the Positions that may make a flight by hand (S1, S3); may be empty
//  file           the Positions that may file a flight plan (DES-STEREO §5: OPS files a stereo route); may be empty. A
//                 Position that works no strips may: filing makes a plan, which posts where the plan routes it
//  fields         schema-fields.js; may be {} (Q22)
//  transfers, outbound, inbound   schema-transfers.js; outbound and inbound may be {}
//  consolidation  who is offered an unstaffed Position's hat, in order (docs/adr/0110; JO 7210.3 2-2-3, 2-6-5):
//                 `{ <pos>: [<pos>, ...] }`, each list non-empty, without itself, no repeats, Positions of THIS file only
//                 (Q18: FAA consolidation is within a facility; DES §2 anti-goal: no file names another)
//  positionClasses, positionLetters, positionRadars   schema-kept.js
// Optional (Q22; their status as the old facility-schema.js had it): airportSurfacePositions, frequencyOwners,
//  positionServices, singleFrequencyApproach, modeCIntruder, planFields, planPostLeadMin, planPurgeMin (schema-kept.js); combinesWith, planPickup (schema-combines.js);
//  ships (schema-ships.js).

const { isRole, ROLE_NAMES } = require('./roles.js');
const { checkFields, surfaceOwnersOf, runwayOwnersOf } = require('./schema-fields.js');
const { checkTransfers, checkHalves } = require('./schema-transfers.js');
const { REQUIRED_KEPT, OPTIONAL_KEPT, checkKept } = require('./schema-kept.js');
const { checkCombines } = require('./schema-combines.js');
const { checkSectorNames } = require('./sector-names.js');
const { checkShips } = require('./schema-ships.js');

const OLD_FORMAT = 'old facility format (ADR 0177): rewrite the file';
// DES §6.4 "Removed", the handoff's list, and two keys the old loader already refused (standingReleases, ADR 0174;
// positionFrequencies, ADR 0171): any of them marks a file written for the old model.
const OLD_KEYS = Object.freeze(['bays', 'hiddenBlocks', 'dataOnly', 'aitAuthorized', 'departureHandoff', 'arrivalFrom',
  'handBack', 'tofiPartners', 'receivers', 'runwayStatus', 'parApproaches', 'approachButtons', 'blockVisibility',
  'standingReleases', 'positionFrequencies']);
const REQUIRED = Object.freeze({
  facility: 'string', displayOrder: 'number', positions: 'array', positionRoles: 'object', sections: 'object',
  create: 'array', file: 'array', fields: 'object', transfers: 'array', outbound: 'object', inbound: 'object', consolidation: 'object',
  ...REQUIRED_KEPT,
});
const KNOWN = Object.freeze([...Object.keys(REQUIRED), ...OPTIONAL_KEPT, 'ships']);
// A Facility id names a world and a file's Facility on the wire: upper-case letters, digits, _, a letter first.
const FACILITY_ID = /^[A-Z][A-Z0-9_]*$/;
const SECTIONS = Object.freeze(['outbound', 'inbound', 'transit']);
const GROUP_BYS = Object.freeze(['runwayEnd']);

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const TYPE_OK = { array: Array.isArray, object: isPlainObject, string: (v) => typeof v === 'string', number: (v) => typeof v === 'number' };
const TYPE_NAME = { array: 'a list', object: 'an object', string: 'a string', number: 'a number' };

function checkOldFormat(c) {
  const old = OLD_KEYS.find(k => own(c, k));
  if (old) return `${old}: ${OLD_FORMAT}`;
  if (isPlainObject(c.singleFrequencyApproach) && own(c.singleFrequencyApproach, 'jurisdiction')) return `singleFrequencyApproach.jurisdiction: ${OLD_FORMAT}`;
  return null;
}

function checkKeys(c) {
  const stray = Object.keys(c).find(k => !KNOWN.includes(k));
  if (stray) return `${stray}: unknown key`;
  for (const [key, type] of Object.entries(REQUIRED)) {
    if (!own(c, key)) return `${key}: missing required key`;
    if (!TYPE_OK[type](c[key])) return `${key}: must be ${TYPE_NAME[type]}`;
  }
  if (!FACILITY_ID.test(c.facility)) return `facility: ${JSON.stringify(c.facility)} is not a Facility id: upper-case letters, digits and underscores, starting with a letter`;
  if (!Number.isInteger(c.displayOrder) || c.displayOrder < 1) return `displayOrder: must be a positive integer, not ${JSON.stringify(c.displayOrder)}`;
  const p = c.positions;
  if (!p.length || p.some(x => typeof x !== 'string' || !x) || new Set(p).size !== p.length) return 'positions: must be a non-empty list of unique Position ids';
  return null;
}

function checkRoles(c) {
  const unknown = Object.keys(c.positionRoles).find(p => !c.positions.includes(p));
  if (unknown) return `positionRoles: names unknown Position ${unknown}`;
  for (const positionId of c.positions) {
    if (!own(c.positionRoles, positionId)) return `positionRoles: no role for Position ${positionId}`;
    const role = c.positionRoles[positionId];
    if (!isRole(role)) return `positionRoles.${positionId}: ${JSON.stringify(role)} is not a role (one of ${ROLE_NAMES.join(', ')})`;
  }
  return null;
}

/** One section entry's name, or a problem. */
function sectionEntry(at, entry) {
  if (typeof entry === 'string') return SECTIONS.includes(entry) ? { name: entry } : { problem: `${at}: ${JSON.stringify(entry)} is not a section (one of ${SECTIONS.join(', ')})` };
  const keys = isPlainObject(entry) ? Object.keys(entry) : [];
  if (keys.length !== 1 || !SECTIONS.includes(keys[0])) return { problem: `${at}: an entry is a section or { <section>: { groupBy } }` };
  const [name] = keys;
  const opts = entry[name];
  if (!isPlainObject(opts) || Object.keys(opts).some(k => k !== 'groupBy')) return { problem: `${at}: ${name} takes only groupBy` };
  if (!GROUP_BYS.includes(opts.groupBy)) return { problem: `${at}: ${name} groupBy ${JSON.stringify(opts.groupBy)} is not one of ${GROUP_BYS.join(', ')}` };
  return { name };
}

function checkSections(c) {
  const unknown = Object.keys(c.sections).find(p => !c.positions.includes(p));
  if (unknown) return `sections: names unknown Position ${unknown}`;
  for (const positionId of c.positions) {
    if (!own(c.sections, positionId)) return `sections: no list for Position ${positionId} (DES §6.4: a Position without a section)`;
    const at = `sections.${positionId}`;
    const list = c.sections[positionId];
    if (!Array.isArray(list)) return `${at}: must be a list of sections ([]: it works no strips)`;
    const seen = new Set();
    for (const entry of list) {
      const { name, problem } = sectionEntry(at, entry);
      if (problem) return problem;
      if (seen.has(name)) return `${at}: names ${name} twice`;
      seen.add(name);
    }
  }
  return null;
}

/** A list of Positions of this file, unique: null or the problem. */
function positionListProblem(at, list, positions) {
  const seen = new Set();
  for (const p of list) {
    if (!positions.includes(p)) return `${at}: names unknown Position ${p}`;
    if (seen.has(p)) return `${at}: names ${p} twice`;
    seen.add(p);
  }
  return null;
}

/** A Position without sections works no strips, except at a ship, where it works the aircraft at her (docs/adr/0220): the first key that gives one some, or null. */
function checkStripless(c) {
  const atShips = Object.values(c.ships ?? {}).flatMap(s => s.positions);
  const none = new Set(c.positions.filter(p => !c.sections[p].length && !atShips.includes(p)));
  const uses = [
    ['create', c.create], ['fields', surfaceOwnersOf(c)],
    ...c.transfers.map((r, i) => [`transfers[${i}]`, [r.from, r.to]]),
    ...['outbound', 'inbound', 'consolidation'].map(key => [key, Object.keys(c[key])]),
    ...Object.entries(c.consolidation).map(([p, list]) => [`consolidation.${p}`, list]),
  ];
  for (const [at, positions] of uses) {
    const found = positions.find(p => none.has(p));
    if (found) return `${at}: ${found} works no strips (sections.${found} is empty)`;
  }
  return null;
}

function checkConsolidation(c) {
  for (const [from, list] of Object.entries(c.consolidation)) {
    if (!c.positions.includes(from)) return `consolidation: names unknown Position ${from}`;
    const at = `consolidation.${from}`;
    if (!Array.isArray(list)) return `${at}: must be a list of Positions offered the hat, in order (docs/adr/0110)`;
    if (!list.length) return `${at}: must not be empty (leave ${from} out instead)`;
    if (list.includes(from)) return `${at}: names itself`;
    const problem = positionListProblem(at, list, c.positions);
    if (problem) return problem;
  }
  return null;
}

/**
 * @param {unknown} c  a parsed facility file
 * @returns {string|null} the first problem, `<key>: <reason>`, or null when the file is valid
 */
function validateFacility(c) {
  if (!isPlainObject(c)) return 'a facility file must be an object';
  const first = checkOldFormat(c) || checkKeys(c) || checkRoles(c) || checkSections(c)
    || positionListProblem('create', c.create, c.positions) || positionListProblem('file', c.file, c.positions)
    || checkConsolidation(c) || checkFields(c) || checkShips(c);
  if (first) return first;
  return checkTransfers(c, { runwayOwners: runwayOwnersOf(c) }) || checkHalves(c) || checkStripless(c)
    || checkKept(c, { surfaceOwners: surfaceOwnersOf(c) }) || checkCombines(c) || checkSectorNames(c);
}

module.exports = { OLD_FORMAT, OLD_KEYS, FACILITY_ID, SECTIONS, GROUP_BYS, validateFacility };
