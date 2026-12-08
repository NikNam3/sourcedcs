#!/usr/bin/env node
'use strict';

// node tools/split-board.js <state dir>   (STATE-MODEL-PLAN-S2 Task 14; DES-STATE-MODEL §11; ADR 0177)
//
// The one-shot carry-over of the old Board file's non-flight parts, run by the human before the first start of the state
// model (createApp refuses to start while <state dir>/efsp-board.json is there: flight-runtime/old-state-guard.js):
//   efsp-stores.json   the airspace registry (definitions, their edits, state, seeded ids) and the beacon code allocator.
//                      A transit names an old flight (docs/adr/0128): not carried. Held codes are carried as they are:
//                      the flight store's first reconcile releases every code no flight holds into the hour's hold (Q35).
//   flight-world.json  a fresh world: no flight, every place initial, and each runway end whose old release mode was
//                      ON_REQ with its releaseSwitch REQUIRED (docs/adr/0174's switch, now a place fact, DES §5.5).
// Every flight, Strip, request and Board op is the old model's and is left behind (the human's fresh start, H201). The old
// file is never changed or deleted; the human deletes it. Either target already there refuses the whole run, and an old
// release mode the facility files cannot place refuses it too (strict, ADR 0095): nothing is half written.
// The facility files are read as crc-sync reads them (CRCSYNC_CONFIG_DIR, CRCSYNC_EFSP_FACILITY_DIR; the state dir given).

const fs = require('fs');
const path = require('path');
const { loadFacilities } = require('../src/facility/load');
const { initialPlaces } = require('../src/flight-runtime/store/places');
const { emptyWorld } = require('../src/flight/engine/world');
const worldFile = require('../src/flight-runtime/store/persist');
const storesFile = require('../src/efsp/stores');

const OLD = 'efsp-board.json';
const STORES = 'efsp-stores.json';
const WORLD = 'flight-world.json';
const MODES = new Set(['AUTO', 'ON_REQ']);

class SplitError extends Error {}

function readOld(file) {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch (e) {
    throw new SplitError(e.code === 'ENOENT' ? `${file}: no ${OLD} here, nothing to split` : `${file}: cannot read: ${e.message}`);
  }
  try { return JSON.parse(raw); } catch (e) { throw new SplitError(`${file}: not valid JSON: ${e.message}`); }
}

/** The kept stores' file body: the airspaces without their transits, the codes as the allocator held them. */
function storesBody(old) {
  const air = old.airspaces || { byTheater: {}, seeded: {} };
  const byTheater = Object.fromEntries(Object.entries(air.byTheater || {})
    .map(([theater, list]) => [theater, list.map(a => ({ ...a, transits: [] }))]));
  const fd = old.flightData || {};
  return JSON.stringify({
    airspaces: { byTheater, seeded: air.seeded || {} },
    codes: { allocated: Array.isArray(fd.codes) ? fd.codes : [], recentlyReleased: Array.isArray(fd.recentlyReleased) ? fd.recentlyReleased : [] },
  });
}

/** A fresh world's places, with each ON_REQ end's switch REQUIRED. */
function placesFrom(old, directory) {
  const places = initialPlaces(directory);
  const modes = (old.releases && old.releases.modes) || {};
  for (const [placeId, mode] of Object.entries(modes)) {
    if (!MODES.has(mode)) throw new SplitError(`${OLD}: release mode ${JSON.stringify(mode)} at ${placeId} is not AUTO or ON_REQ`);
    const place = Object.hasOwn(places, placeId) ? places[placeId] : null;
    if (!place || !place.facts.releaseSwitch) throw new SplitError(`${OLD}: release mode at ${placeId}, which is no runway end of the facility files`);
    if (mode === 'ON_REQ') {
      const sw = place.facts.releaseSwitch;
      places[placeId] = { ...place, facts: { ...place.facts, releaseSwitch: { ...sw, state: 'REQUIRED', version: sw.version + 1 } } };
    }
  }
  return places;
}

function split(dir, env) {
  const target = (name) => path.join(dir, name);
  for (const name of [STORES, WORLD]) if (fs.existsSync(target(name))) throw new SplitError(`${target(name)} exists: nothing written`);
  const old = readOld(target(OLD));
  const { directory } = loadFacilities({ env: { ...env, CRCSYNC_STATE_DIR: dir } });
  const now = Date.now();
  const stores = storesBody(old);
  const places = placesFrom(old, directory);
  const world = worldFile.bodyOf({ missionId: null, next: 1, world: { ...emptyWorld(), places }, items: [], views: {},
    undoFloors: {}, outbox: [], planLinks: {} });

  // Both written beside their targets and read back by crc-sync's own strict readers before either is renamed into place.
  const staged = (name) => `${target(name)}.split`;
  try {
    storesFile.writeStoresFile(staged(STORES), stores, Number.isFinite(old.persistedWallAt) ? old.persistedWallAt : now);
    storesFile.readStoresFile(staged(STORES));
    worldFile.writeWorldFile(staged(WORLD), world, now);
    worldFile.readWorldFile(staged(WORLD), directory);
  } catch (e) {
    for (const name of [STORES, WORLD]) fs.rmSync(staged(name), { force: true });
    throw new SplitError(e.message);
  }
  fs.renameSync(staged(STORES), target(STORES));
  fs.renameSync(staged(WORLD), target(WORLD));
  const required = Object.values(places).filter(p => p.facts.releaseSwitch && p.facts.releaseSwitch.state === 'REQUIRED').map(p => p.id);
  return { stores: target(STORES), world: target(WORLD), required };
}

if (require.main === module) {
  const dir = process.argv[2];
  if (!dir) {
    process.stderr.write('usage: node tools/split-board.js <state dir>\n');
    process.exit(2);
  }
  try {
    const r = split(path.resolve(dir), process.env);
    process.stdout.write(`wrote ${r.stores} and ${r.world} (release REQUIRED at: ${r.required.join(', ') || 'none'}); `
      + `${OLD} is untouched: delete it before starting crc-sync\n`);
  } catch (e) {
    process.stderr.write(`split-board: ${e.message}\n`);
    process.exit(1);
  }
}

module.exports = { split, SplitError };
