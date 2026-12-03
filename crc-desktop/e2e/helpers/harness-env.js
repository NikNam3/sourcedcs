'use strict';

/* What the Playwright harness gives crc-sync: the environment, and the files in its throwaway state directory. Also the
 * SOT's environment: the harness runs a SOT on PGlite (sot/tools/harness-server.ts) next to the fake DCS, since crc-sync
 * gets the theater and the mission time only from the SOT, and the imports of refdata/ and the station frequencies into
 * it (importEnv).
 *
 * One module, three users: playwright.config.js (the first boot), e2e/helpers/sync-supervisor.js (every reset restart), and
 * tests/e2e-boot.test.mjs (which boots crc-sync exactly as the harness does, in `npm test`, so a change to a state or
 * config shape that the harness's files no longer satisfy fails there in two seconds instead of killing every spec;
 * `371bedde` was that break). The airspace file is a COPY of crc-sync's shipped default, never a literal, so it follows
 * the default's shape.
 */

const fs = require('fs');
const path = require('path');
const { fakeDcsPort } = require('./fake-dcs');

const SYNC_DIR = path.join(__dirname, '..', '..', '..', 'crc-sync');
const SOT_DIR = path.join(__dirname, '..', '..', '..', 'sot');

/** crc-sync's port for an E2E_LANE (playwright.config.js checks the lane). */
const syncPortOf = (lane) => 3010 + lane;
/** Where the harness's SOT listens: next to crc-sync's port, so every lane has its own. */
const sotPort = (syncPort) => syncPort + 300;
// The keys of the harness's SOT, throwaway values: the SOT is on loopback and lives for one run. crc-sync's, and
// sourcedcs-web's, which the specs send flight plans and bookings with (helpers/sot.js), as the web does. The SOT
// refuses two apps with one key, so they differ. Admin's, which the supervisor imports refdata/ and the frequencies with
// at start (sot/tools/import-reference.ts, import-frequencies.ts), as the human does once on the server.
const SOT_KEY = 'e2e-harness-sot-key';
const SOT_WEB_KEY = 'e2e-harness-web-key';
const SOT_ADMIN_KEY = 'e2e-harness-admin-key';
const REFDATA_DIR = path.join(__dirname, '..', '..', '..', 'refdata');
// The station frequencies (crc-sync docs/adr/0171) come only from the SOT: the supervisor imports the SOT's own fixtures,
// prod's shape with prod's values (sot/tests/fixtures/frequencies/, DES-SSOT-P05-FREQ §7). Their facility file still has
// the SFA pool's values (232.1 to 236.1), which the shipped facility file no longer carries.
const FREQUENCY_FIXTURES = path.join(SOT_DIR, 'tests', 'fixtures', 'frequencies');
const STEREO_FIXTURE = path.join(__dirname, '..', 'fixtures', 'l16-stereo-routes.json');

// Written once at the first boot and kept across resets: read-only inputs, not state the service writes. `terrain` is the
// DCS terrain cache directory (crc-sync docs/adr/0133), also read-only to crc-sync; empty unless a spec writes a synthetic
// grid there before its fake DCS loads the mission (terrain-contours.spec.js, which removes it again).
const KEEP = ['efsp-instrumentation.json', 'efsp-stereo-routes.json', 'terrain'];

// The facility directory inside the state directory (CRCSYNC_EFSP_FACILITY_DIR). Not kept across a reset: a spec may write a
// Facility there (setFacilityConfig persists to it), so a reset deletes it and copies the fixtures in again.
const FACILITY_DIR_NAME = 'facilities';
const CRC_DESKTOP_DIR = path.join(__dirname, '..', '..');

/**
 * The extra facility files a run starts with: every efsp-facility-*.json of E2E_FACILITY_FIXTURES (a directory, relative to
 * crc-desktop, e.g. e2e/fixtures/facilities for two-towers.spec.js), or none when it is unset. An unreadable directory is
 * an error: a run that asked for fixtures never starts without them.
 */
function facilityFixtures(dir = process.env.E2E_FACILITY_FIXTURES) {
  if (!dir) return [];
  const abs = path.resolve(CRC_DESKTOP_DIR, dir);
  const names = fs.readdirSync(abs).filter(n => /^efsp-facility-[a-z0-9-]+\.json$/.test(n));
  if (!names.length) throw new Error(`E2E_FACILITY_FIXTURES=${dir}: no efsp-facility-*.json in ${abs}`);
  return names.map(n => path.join(abs, n));
}

/** Copies the facility fixtures into the state directory's facility directory (made even with none). */
function seedFacilities(stateDir, fixtures = facilityFixtures()) {
  const dir = path.join(stateDir, FACILITY_DIR_NAME);
  fs.mkdirSync(dir, { recursive: true });
  for (const f of fixtures) fs.copyFileSync(f, path.join(dir, path.basename(f)));
}

/** crc-sync's environment for the harness: every durable file redirected into `stateDir`, no DCS, no SRS. */
function syncEnv(stateDir, port) {
  const stateFile = (name) => path.join(stateDir, name);
  return {
    PORT: String(port),
    // The whole state directory is the harness's (ROLES-PLAN-S7 Review Focus 3): every file crc-sync reads from state/
    // first or writes (facility copies, efsp-carriers.json, apt-config.json, the collab overlay, tuning layers) is the
    // throwaway one, never the developer's crc-sync/state/. The facility directory is inside it; seedState and wipeState
    // fill it from E2E_FACILITY_FIXTURES.
    CRCSYNC_STATE_DIR: stateDir,
    CRCSYNC_EFSP_FACILITY_DIR: stateFile(FACILITY_DIR_NAME),
    // state-paths.js's override short-circuits BOTH the read and the write, so this also escapes the `config/` fallback,
    // which is what made a "cleared" Board keep coming back during development.
    CRCSYNC_EFSP_BOARD_SNAPSHOT_PATH: stateFile('efsp-board.json'),
    CRCSYNC_EFSP_MUTATION_LOG_PATH: stateFile('efsp-mutations.jsonl'),
    CRCSYNC_EFSP_AIRSPACES_PATH: stateFile('efsp-airspaces.json'),
    CRCSYNC_EFSP_STEREO_ROUTES_PATH: stateFile('efsp-stereo-routes.json'),
    CRCSYNC_TERRAIN_CACHE_DIR: stateFile('terrain'),
    CRCSYNC_TERRAIN_SHIPPED_DIR: '', // the shipped data/terrain/ caches would mask the harness's radars
    // No MapTiler key. server.js runs dotenv, and dotenv never overrides a key already set, so an empty value here keeps
    // the developer's key in crc-sync/.env out of every run: with it, each run pre-warmed the DEM into an empty cache and
    // re-asked for every failed tile on each coverage tick, against the real account's quota.
    CRCSYNC_MAPTILER_KEY: '',
    CRCSYNC_MAPTILER_CLIENT_KEY: '',
    // WP8's durable files (crc-sync docs/adr/0065). Without these a run writes metrics into the worktree's crc-sync/state/ and
    // reads old buckets back on the next run (L15, T11). The instrumentation config is read-only, so it points at a copy of
    // the shipped default, never at a stale state/ override.
    CRCSYNC_EFSP_METRICS_PATH: stateFile('efsp-metrics.json'),
    CRCSYNC_EFSP_TRAFFIC_COUNT_PATH: stateFile('efsp-traffic-count.jsonl'),
    CRCSYNC_EFSP_INSTRUMENTATION_CONFIG_PATH: stateFile('efsp-instrumentation.json'),
    // The NLA double-tap guard off (crc-sync docs/adr/0096): a spec that presses twice must not depend on how fast crc-sync
    // received the first. e2e/nla-guard.spec.js turns a guard back on for itself through the test hook.
    CRCSYNC_NLA_GUARD_MS: '0',
    // No DCS, no SRS. Both clients retry forever and neither blocks the EFSP subsystem, so a closed port keeps the run hermetic
    // and fails fast instead of hanging on a real host. crc-sync reads CRCSYNC_* first and the unprefixed names second
    // (grpc-client.js / srs-client.js), and dotenv never overrides a key already set, so both are set here: a CRCSYNC_* key
    // in crc-sync/.env must not point a run at a real DCS.
    // Nothing listens here unless a spec starts helpers/fake-dcs.js, so this is "no DCS" for every spec that does not.
    CRCSYNC_DCS_GRPC_HOST: `127.0.0.1:${fakeDcsPort(Number(port))}`,
    DCS_GRPC_HOST: `127.0.0.1:${fakeDcsPort(Number(port))}`,
    // The mission session (which theater is loaded) belongs to the throwaway state directory: without this a loaded mission
    // is written into the checkout's crc-sync/state/ and read back by every later run.
    CRCSYNC_MISSION_SESSION_PATH: stateFile('mission-session.json'),
    CRCSYNC_SRS_HOST: '127.0.0.1',
    CRCSYNC_SRS_PORT: '1',
    SRS_HOST: '127.0.0.1',
    SRS_PORT: '1',
    // The harness's SOT (sotEnv). Set here, so a CRCSYNC_SOT_URL in crc-sync/.env never points a run at a real SOT.
    CRCSYNC_SOT_URL: `http://127.0.0.1:${sotPort(Number(port))}`,
    SOT_KEY_CRC_SYNC: SOT_KEY,
    // The calendar's booking link, fixed so a developer's crc-sync/.env cannot change it (airspace-panel.spec.js).
    CRCSYNC_SOURCEDCS_WEB_PUBLIC_URL: 'https://sourcedcs.page',
  };
}

/**
 * The harness SOT's environment, next to crc-sync on `syncPort`: it reads the sim from the same fake DCS port, so with no
 * fake DCS started it answers NO_DCS. Only the three harness keys: the caller drops every other SOT_* variable it inherits.
 */
function sotEnv(syncPort) {
  return {
    PORT: String(sotPort(syncPort)),
    SOT_DCS_GRPC_HOST: `127.0.0.1:${fakeDcsPort(syncPort)}`,
    SOT_KEY_CRC_SYNC: SOT_KEY,
    SOT_KEY_SOURCEDCS_WEB: SOT_WEB_KEY,
    SOT_KEY_ADMIN: SOT_ADMIN_KEY,
  };
}

/** The import tool's environment against the harness SOT next to crc-sync on `syncPort` (sot/tools/sot-http.ts). */
function importEnv(syncPort) {
  return {
    SOT_URL: `http://127.0.0.1:${sotPort(syncPort)}`,
    SOT_KEY_ADMIN: SOT_ADMIN_KEY,
    SOT_ACTOR_NAME: 'E2E HARNESS',
  };
}

/** The airspace list as a first boot has it: a copy of crc-sync's shipped default. */
function seedAirspaces(stateDir) {
  fs.copyFileSync(path.join(SYNC_DIR, 'config', 'efsp-airspaces.json'), path.join(stateDir, 'efsp-airspaces.json'));
}

/**
 * Fills a state directory the way the first boot needs it. `stereo` is a file, or 'none' for an empty table
 * (E2E_STEREO_ROUTES in playwright.config.js; the default is the two-route fixture l16-picker-and-times.spec.js picks from).
 * `facilities`: the facility files to start with, default facilityFixtures() (E2E_FACILITY_FIXTURES).
 */
function seedState(stateDir, { stereo = STEREO_FIXTURE, facilities } = {}) {
  seedAirspaces(stateDir);
  seedFacilities(stateDir, facilities);
  fs.writeFileSync(path.join(stateDir, 'efsp-stereo-routes.json'), stereo === 'none' ? '[]' : fs.readFileSync(stereo));
  fs.copyFileSync(path.join(SYNC_DIR, 'config', 'efsp-instrumentation.json'), path.join(stateDir, 'efsp-instrumentation.json'));
}

/**
 * What a reset does between two crc-sync processes: everything the service wrote goes (the facility directory too), the
 * airspace list and the facility fixtures start as a first boot's.
 */
function wipeState(stateDir) {
  for (const name of fs.readdirSync(stateDir)) {
    if (KEEP.includes(name)) continue;
    fs.rmSync(path.join(stateDir, name), { recursive: true, force: true });
  }
  seedAirspaces(stateDir);
  seedFacilities(stateDir);
}

module.exports = { SYNC_DIR, SOT_DIR, REFDATA_DIR, FREQUENCY_FIXTURES, STEREO_FIXTURE, SOT_WEB_KEY, SOT_ADMIN_KEY, syncEnv, sotEnv, importEnv, sotPort, syncPortOf, seedState, wipeState, facilityFixtures };
