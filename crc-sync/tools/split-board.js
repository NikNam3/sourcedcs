#!/usr/bin/env node
'use strict';

// node tools/split-board.js <state dir>   (STATE-MODEL-PLAN-S2 Task 14; DES-STATE-MODEL §11; ADR 0177)
//
// The one-shot carry-over of the old Board file's non-flight parts, run by the human before the first start of the state
// model (createApp refuses to start while <state dir>/efsp-board.json is there: flight-runtime/old-state-guard.js):
//   efsp-stores.json   the airspace registry (definitions, their edits, state, seeded ids) and the beacon code allocator.
//                      A transit names an old flight (docs/adr/0128): not carried. Held codes are carried as they are:
//                      the flight store's first reconcile releases every code no flight holds into the hour's hold (Q35).
//                      An area whose controlling or using Facility no facility file names (the old carrier's CVN-72-CCA,
//                      H204) is dropped and listed; its id stays in `seeded`, so the standing list never brings it back
//                      (end review R3b M1, R4 I2; start-up refuses such an area: airspace-store.js restore).
//   flight-world.json  a fresh world: no flight, every place initial, but for what the old Board held of them:
//                      each runway end whose old release mode was ON_REQ has its releaseSwitch REQUIRED (docs/adr/0174's
//                      switch, now a place fact, DES §5.5), and each runway whose old status was not OPEN has that
//                      status as its runwayStatus (the states are the old machine's, facts/place/runway-status.js; end
//                      review R3b I1). The old status's extras (who closed it and why, the last inspection, a request to
//                      tower, the active runway, a runway change, the PAR values) were cut with the old store (1A).
//   flight-archive/efsp-mutations-pre-0177/   a copy of the old audit log (efsp-mutations.jsonl and its day segments),
//                      byte for byte (DES §11: "the old audit log is archived as it is"; R3b M4). The live log stays where
//                      it is: the kept stores go on appending to it, and the airspace log-tail check reads it at start.
// Every flight, Strip, request and Board op is the old model's and is left behind (the human's fresh start, H201). The old
// file is never changed or deleted; the human deletes it. Any target already there refuses the whole run, and an old
// release mode or runway status the facility files cannot place refuses it too (strict, ADR 0095): nothing is half
// written. The facility files are read as crc-sync reads them (CRCSYNC_CONFIG_DIR, CRCSYNC_EFSP_FACILITY_DIR; the state
// dir given). Every file is read and written under <state dir> by its default name: the CRCSYNC_EFSP_STORES_PATH,
// CRCSYNC_FLIGHT_WORLD_PATH, CRCSYNC_EFSP_MUTATION_LOG_PATH, CRCSYNC_FLIGHT_ARCHIVE_DIR and
// CRCSYNC_EFSP_BOARD_SNAPSHOT_PATH overrides are not read (prod sets none; R3b M6).

const fs = require('fs');
const path = require('path');
const { loadFacilities } = require('../src/facility/load');
const { initialPlaces } = require('../src/flight-runtime/store/places');
const { emptyWorld } = require('../src/flight/engine/world');
const worldFile = require('../src/flight-runtime/store/persist');
const storesFile = require('../src/efsp/stores');
const { DERIVED_FACILITY_IDS } = require('../src/efsp/facility-ranges');
const { states: RUNWAY_STATES } = require('../src/flight/facts/place/runway-status');

const OLD = 'efsp-board.json';
const STORES = 'efsp-stores.json';
const WORLD = 'flight-world.json';
const AUDIT = path.join('flight-archive', 'efsp-mutations-pre-0177');
// The old audit log: the live file and its day segments (src/efsp/mutation-log.js's names).
const AUDIT_FILE = /^efsp-mutations(?:\.\d{4}-\d{2}-\d{2}(?:\.\d+)?)?\.jsonl$/;
const MODES = new Set(['AUTO', 'ON_REQ']);

class SplitError extends Error {}

function readOld(file) {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch (e) {
    throw new SplitError(e.code === 'ENOENT' ? `${file}: no ${OLD} here, nothing to split` : `${file}: cannot read: ${e.message}`);
  }
  try { return JSON.parse(raw); } catch (e) { throw new SplitError(`${file}: not valid JSON: ${e.message}`); }
}

/** The Facility of `def` no facility file names (controlling first, then using), or null. */
function strangerOf(def, known) {
  return [def.controllingFacilityId, def.usingFacilityId].find(f => typeof f === 'string' && !known.has(f)) ?? null;
}

/**
 * The kept stores' file body: the airspaces without their transits and without the areas of a Facility no file names,
 * the codes as the allocator held them.
 * @returns {{ body: string, dropped: Array<{ theater, airspaceId, facilityId }> }}
 */
function storesBody(old, directory) {
  const known = new Set([...directory.facilityIds(), ...DERIVED_FACILITY_IDS]);
  const air = old.airspaces || { byTheater: {}, seeded: {} };
  const dropped = [];
  const byTheater = {};
  for (const [theater, list] of Object.entries(air.byTheater || {})) {
    byTheater[theater] = [];
    for (const a of list) {
      const facilityId = strangerOf((a && a.definition) || {}, known);
      if (facilityId) dropped.push({ theater, airspaceId: a.airspaceId, facilityId });
      else byTheater[theater].push({ ...a, transits: [] });
    }
  }
  const fd = old.flightData || {};
  const body = JSON.stringify({
    airspaces: { byTheater, seeded: air.seeded || {} },
    codes: { allocated: Array.isArray(fd.codes) ? fd.codes : [], recentlyReleased: Array.isArray(fd.recentlyReleased) ? fd.recentlyReleased : [] },
  });
  return { body, dropped };
}

const withFact = (place, name, state) => {
  const fact = place.facts[name];
  return { ...place, facts: { ...place.facts, [name]: { ...fact, state, version: fact.version + 1 } } };
};

/** Each ON_REQ end's switch REQUIRED (the old release modes). */
function placeReleases(old, places) {
  const modes = (old.releases && old.releases.modes) || {};
  for (const [placeId, mode] of Object.entries(modes)) {
    if (!MODES.has(mode)) throw new SplitError(`${OLD}: release mode ${JSON.stringify(mode)} at ${placeId} is not AUTO or ON_REQ`);
    const place = Object.hasOwn(places, placeId) ? places[placeId] : null;
    if (!place || !place.facts.releaseSwitch) throw new SplitError(`${OLD}: release mode at ${placeId}, which is no runway end of the facility files`);
    if (mode === 'ON_REQ') places[placeId] = withFact(place, 'releaseSwitch', 'REQUIRED');
  }
}

/** The runway place of the old record's runway (`05/23` at a Facility's field): the one whose ends are those, or a refusal. */
function runwayPlaceOf(places, directory, facilityId, runwayId) {
  const named = `runway ${JSON.stringify(runwayId)} of ${JSON.stringify(facilityId)}`;
  if (typeof runwayId !== 'string' || !runwayId) throw new SplitError(`${OLD}: a runway status names no runway (${named})`);
  const ends = runwayId.split('/').sort();
  const matches = directory.fieldsOfFacility(facilityId).flatMap(field => {
    const want = ends.map(e => `${field}/${e}`).join(' ');
    return Object.values(places).filter(p => p.placeKind === 'runway' && [...p.values.ends].sort().join(' ') === want);
  });
  if (matches.length === 0) throw new SplitError(`${OLD}: a status for ${named}, which is no runway of the facility files`);
  if (matches.length > 1) throw new SplitError(`${OLD}: ${named} is a runway of several fields (${matches.map(p => p.id).join(', ')})`);
  return matches[0];
}

/** Each runway's old status (OPEN is the initial: nothing to carry). */
function placeRunwayStatuses(old, places, directory) {
  for (const record of Array.isArray(old.runwayStatuses) ? old.runwayStatuses : []) {
    for (const r of (record && Array.isArray(record.runways)) ? record.runways : []) {
      const place = runwayPlaceOf(places, directory, record.facilityId, r && r.runwayId);
      if (!RUNWAY_STATES.includes(r.status)) throw new SplitError(`${OLD}: runway ${r.runwayId} of ${record.facilityId} has the status ${JSON.stringify(r.status)}, not one of ${RUNWAY_STATES.join(', ')}`);
      if (r.status !== 'OPEN') places[place.id] = withFact(place, 'runwayStatus', r.status);
    }
  }
}

/** A fresh world's places with the old release modes and runway statuses on them. */
function placesFrom(old, directory) {
  const places = initialPlaces(directory);
  placeReleases(old, places);
  placeRunwayStatuses(old, places, directory);
  return places;
}

/** Copies the old audit log's files into `to` (made), byte for byte. @returns {string[]} the names copied */
function copyAudit(dir, to) {
  const names = fs.readdirSync(dir).filter(n => AUDIT_FILE.test(n)).sort();
  fs.mkdirSync(to, { recursive: true });
  for (const n of names) fs.copyFileSync(path.join(dir, n), path.join(to, n), fs.constants.COPYFILE_EXCL);
  return names;
}

function split(dir, env) {
  const target = (name) => path.join(dir, name);
  for (const name of [STORES, WORLD, AUDIT]) if (fs.existsSync(target(name))) throw new SplitError(`${target(name)} exists: nothing written`);
  const old = readOld(target(OLD));
  const { directory } = loadFacilities({ env: { ...env, CRCSYNC_STATE_DIR: dir } });
  const now = Date.now();
  const { body: stores, dropped } = storesBody(old, directory);
  const places = placesFrom(old, directory);
  const world = worldFile.bodyOf({ missionId: null, next: 1, world: { ...emptyWorld(), places }, items: [], views: {},
    undoFloors: {}, outbox: [], planLinks: {} });

  // Every target is written beside itself (the two files read back by crc-sync's own strict readers) before any is
  // renamed into place.
  const staged = (name) => `${target(name)}.split`;
  const unstage = () => { for (const name of [STORES, WORLD, AUDIT]) fs.rmSync(staged(name), { recursive: true, force: true }); };
  let audit;
  try {
    storesFile.writeStoresFile(staged(STORES), stores, Number.isFinite(old.persistedWallAt) ? old.persistedWallAt : now);
    storesFile.readStoresFile(staged(STORES));
    worldFile.writeWorldFile(staged(WORLD), world, now);
    worldFile.readWorldFile(staged(WORLD), directory);
    audit = copyAudit(dir, staged(AUDIT));
  } catch (e) {
    unstage();
    throw new SplitError(e.message);
  }
  for (const name of [STORES, WORLD, AUDIT]) fs.renameSync(staged(name), target(name));
  const moved = (name) => Object.values(places).filter(p => p.facts[name] && p.facts[name].version > 0);
  return { stores: target(STORES), world: target(WORLD), audit: { dir: target(AUDIT), files: audit },
    required: moved('releaseSwitch').map(p => p.id), runways: moved('runwayStatus').map(p => `${p.id} ${p.facts.runwayStatus.state}`), dropped };
}

if (require.main === module) {
  const dir = process.argv[2];
  if (!dir) {
    process.stderr.write('usage: node tools/split-board.js <state dir>\n');
    process.exit(2);
  }
  try {
    const r = split(path.resolve(dir), process.env);
    const out = [
      `wrote ${r.stores} and ${r.world}`,
      `  release REQUIRED at: ${r.required.join(', ') || 'none'}`,
      `  runway status carried: ${r.runways.join(', ') || 'none (every runway OPEN)'}`,
      `  areas dropped (a Facility no facility file names): ${r.dropped.map(d => `${d.airspaceId} (${d.theater}, ${d.facilityId})`).join(', ') || 'none'}`,
      `  old audit log copied to ${r.audit.dir}: ${r.audit.files.join(', ') || 'no file'}`,
      `${OLD} is untouched: delete it before starting crc-sync`,
    ];
    process.stdout.write(`${out.join('\n')}\n`);
  } catch (e) {
    process.stderr.write(`split-board: ${e.message}\n`);
    process.exit(1);
  }
}

module.exports = { split, SplitError };
