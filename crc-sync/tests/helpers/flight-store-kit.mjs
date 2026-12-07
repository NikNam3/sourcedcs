// The flight store's test kit (STATE-MODEL-PLAN-S2 Task 9): a temp state directory, the Incirlik (and Center) facility
// directory from tests/fixtures/facility-s2, the fixture Lookups over the store's world (releaseSwitch reads the
// world's place fact; staffed reads a set the test changes), a mission clock and a wall clock the test moves, a log that
// records, and a real CodeAllocator. `roles` replaces the fixture's Position -> role map (fixtureLookups' `roles`).
// `make()` builds a store over the same files, so a second call is a restart.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fixtureLookups, INCIRLIK_POSITIONS } from './flight-lookups.mjs';

const require = createRequire(import.meta.url);
const { createFlightStore } = require('../../src/flight-runtime/store/flight-store.js');
const { createDirectory } = require('../../src/facility/directory.js');
const { CodeAllocator } = require('../../src/efsp/code-allocator.js');

const FIXTURES = path.join(import.meta.dirname, '../fixtures/facility-s2');
export const GRACE_MS = 15000;

/** A directory over the named fixture files (default Incirlik and the Center). */
export function directoryOf(names = ['incirlik', 'center']) {
  return createDirectory(names.map(n => ({ config: JSON.parse(fs.readFileSync(path.join(FIXTURES, `efsp-facility-${n}.json`), 'utf8')) })));
}

export function storeKit({ directory = directoryOf(), now = 1000, wall = 1_000_000, roles } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flight-store-'));
  const env = { CRCSYNC_STATE_DIR: dir, CRCSYNC_CONFIG_DIR: path.join(dir, 'no-config') };
  const t = { now, wall };
  const staffed = new Set(INCIRLIK_POSITIONS);
  const logs = [];
  const log = { warn: (m, d) => logs.push(['warn', m, d]), error: (m, d) => logs.push(['error', m, d]), info: () => {} };
  const codeAllocator = new CodeAllocator({ clock: { now: () => t.wall } });
  const lookupsFor = (world) => fixtureLookups({ world, ...(roles ? { roles } : {}), staffed: (p) => staffed.has(p),
    releaseSwitch: (end) => world.places[end]?.facts.releaseSwitch?.state ?? null });
  const kit = {
    dir, env, t, staffed, logs, codeAllocator, directory,
    files: { world: path.join(dir, 'flight-world.json'), history: path.join(dir, 'flight-history.jsonl'), archive: path.join(dir, 'flight-archive') },
    make: (over = {}) => createFlightStore({ env, clock: { now: () => t.now }, wallClock: { now: () => t.wall }, directory,
      lookupsFor, log, signOnGraceMs: GRACE_MS, codeAllocator, ...over }),
    worldFile: () => JSON.parse(fs.readFileSync(kit.files.world, 'utf8')),
    historyLines: () => (fs.existsSync(kit.files.history)
      ? fs.readFileSync(kit.files.history, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : []),
  };
  return kit;
}

const hatsOf = (hats) => (Array.isArray(hats) ? hats : [hats]);

/** A controller's create. */
export const create = (hats, callsign, extra = {}) => ({ source: 'controller', hat: hatsOf(hats)[0], sessionHats: hatsOf(hats),
  create: { callsign, rules: 'IFR', airborne: false, ...extra } });

/** A controller's fact entry on `subjectId`, based on the fact's version in the store's world. */
export function entry(store, hats, subjectId, fact, kind, args = {}) {
  const rec = store.world().flights[subjectId] ?? store.world().places[subjectId];
  return { source: 'controller', hat: hatsOf(hats)[0], sessionHats: hatsOf(hats), subjectId, fact, kind, args,
    basedOnVersion: rec.facts[fact].version };
}

/** store.apply, which must be ok: its item. */
export function ok(store, input) {
  const out = store.apply(input);
  if (!out.ok) throw new Error(`refused: ${JSON.stringify(out.refusal)}`);
  return out.item;
}

/** The one flight the store's world holds with `callsign`. */
export const flightNamed = (store, callsign) => Object.values(store.world().flights).find(f => f.callsign === callsign);
