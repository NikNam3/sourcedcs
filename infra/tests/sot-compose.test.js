// The single-source-of-truth service's place in the stack (docs/wip/DES-SSOT.md §5): sot-postgres is reachable only
// on the `internal` network, neither service publishes a port, both carry a memory limit, nginx never routes the SOT,
// and the deploy pulls the sot image but never the third-party postgres one (CLAUDE.md, "found the hard way").
// Run: node --test infra/tests/*.test.js. infra-nginx-check.yml installs nothing, so this reads the compose file as
// structured text (service blocks by indentation) instead of with a YAML library.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const repo = path.join(__dirname, '..', '..');
const compose = fs.readFileSync(path.join(repo, 'infra/docker-compose.yml'), 'utf8');
const deploy = fs.readFileSync(path.join(repo, '.github/workflows/deploy.yml'), 'utf8');

// The lines of one top-level section (`services:`, `volumes:`), comments and blank lines dropped.
function section(name) {
  const lines = compose.split('\n');
  const start = lines.indexOf(`${name}:`);
  assert.notStrictEqual(start, -1, `compose has no top-level ${name}:`);
  const out = [];
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line)) break;
    if (line.trim() === '' || line.trim().startsWith('#')) continue;
    out.push(line);
  }
  return out;
}

// A service's own lines (everything indented under `  <name>:`).
function service(name) {
  const lines = section('services');
  const start = lines.indexOf(`  ${name}:`);
  assert.notStrictEqual(start, -1, `compose has no service ${name}`);
  const out = [];
  for (const line of lines.slice(start + 1)) {
    if (/^ {0,2}\S/.test(line)) break;
    out.push(line);
  }
  return out;
}

// The service's direct keys (4-space indent), e.g. 'image', 'ports', 'mem_limit'.
const keysOf = (lines) => lines.filter((l) => /^ {4}[\w-]+:/.test(l)).map((l) => l.trim().split(':')[0]);

// The list items directly under a service key (`    networks:` then `      - x`).
function listOf(lines, key) {
  const start = lines.indexOf(`    ${key}:`);
  if (start === -1) return null;
  const out = [];
  for (const line of lines.slice(start + 1)) {
    const m = /^ {6}- (.+)$/.exec(line);
    if (!m) break;
    out.push(m[1].trim());
  }
  return out;
}

test('sot-postgres is on the internal network only and publishes no port', () => {
  const pg = service('sot-postgres');
  assert.deepStrictEqual(listOf(pg, 'networks'), ['internal']);
  assert.ok(!keysOf(pg).includes('ports'), 'sot-postgres must not publish a port');
});

test('sot publishes no port', () => {
  assert.ok(!keysOf(service('sot')).includes('ports'), 'sot must not publish a port');
});

test('sot-postgres and sot both carry a mem_limit', () => {
  assert.ok(keysOf(service('sot-postgres')).includes('mem_limit'), 'sot-postgres needs mem_limit');
  assert.ok(keysOf(service('sot')).includes('mem_limit'), 'sot needs mem_limit');
});

// Measured idle RSS with Postgres and the DCS link is about 98 MB (grpc-js and protobufjs alone about 45 MB): 128m
// left too little room above it (ADR 0168).
test('sot has mem_limit 160m', () => {
  assert.ok(service('sot').includes('    mem_limit: 160m'), 'sot needs mem_limit: 160m');
});

// service_healthy would make `docker compose up -d` exit 1 whenever sot-postgres fails (e.g. SOT_DB_PASSWORD unset),
// and deploy.yml runs it under `set -e`, so one broken database would fail every deploy. sot exits while the database
// is unreachable and its restart policy retries it, so a plain start-order dependency is enough.
test('sot depends on sot-postgres without waiting for it to be healthy', () => {
  const sot = service('sot');
  assert.deepStrictEqual(listOf(sot, 'depends_on'), ['sot-postgres']);
  assert.ok(!sot.some((l) => l.includes('service_healthy')), 'sot must not wait for service_healthy');
});

test('sot has a wget healthcheck on /healthz and caps its V8 heap under mem_limit', () => {
  const sot = service('sot');
  const at = sot.indexOf('    healthcheck:');
  assert.notStrictEqual(at, -1, 'sot needs a healthcheck');
  const check = [];
  for (const line of sot.slice(at + 1)) {
    if (!/^ {6}\S/.test(line)) break;
    check.push(line.trim());
  }
  assert.deepStrictEqual(check, [
    'test: ["CMD", "wget", "-qO-", "http://127.0.0.1:3100/healthz"]',
    'interval: 30s',
    'timeout: 5s',
    'retries: 3',
    'start_period: 20s',
  ]);
  assert.ok(listOf(sot, 'environment').includes('NODE_OPTIONS=--max-old-space-size=64'), 'sot needs NODE_OPTIONS');
});

// An unhealthy SOT must never fail a deploy: no service waits for sot to be healthy.
test('no service depends on sot with service_healthy', () => {
  const lines = section('services');
  lines.forEach((line, i) => {
    if (line.trim() !== 'sot:' || !/^ {6}sot:$/.test(line)) return;
    assert.notStrictEqual(lines[i + 1]?.trim(), 'condition: service_healthy', 'a service waits for sot to be healthy');
  });
});

test('the sot-pgdata volume is declared', () => {
  assert.ok(section('volumes').includes('  sot-pgdata:'), 'top-level volumes must declare sot-pgdata');
});

test('every deploy pull names sot and never postgres or sot-postgres', () => {
  const pulls = deploy.split('\n').filter((l) => /docker compose pull\b/.test(l) && !l.trim().startsWith('#'));
  assert.ok(pulls.length > 0, 'deploy.yml has no docker compose pull');
  for (const line of pulls) {
    const words = line.trim().split(/\s+/);
    assert.ok(words.includes('sot'), `pull does not name sot: ${line.trim()}`);
    assert.ok(!words.some((w) => /postgres/.test(w)), `pull names a postgres image: ${line.trim()}`);
  }
});

// The weather service (ADR 0192): the SOT is its only address, nobody can reach it, and the deploy pulls it.
test('weather reaches the SOT with its own key and nothing else, and publishes no port', () => {
  const weather = service('weather');
  const env = listOf(weather, 'environment');
  assert.ok(env.includes('SOURCEDCS_SOT_URL=http://sot:3100'), 'weather needs SOURCEDCS_SOT_URL');
  assert.ok(env.includes('SOT_KEY_WEATHER=${SOT_KEY_WEATHER:-}'), 'weather needs SOT_KEY_WEATHER');
  assert.deepStrictEqual(env.filter((e) => /https?:/.test(e)), ['SOURCEDCS_SOT_URL=http://sot:3100']);
  assert.ok(listOf(service('sot'), 'environment').includes('SOT_KEY_WEATHER=${SOT_KEY_WEATHER:-}'), 'sot needs the same key');
  assert.ok(!keysOf(weather).includes('ports'), 'weather must not publish a port');
  assert.ok(keysOf(weather).includes('mem_limit'), 'weather needs mem_limit');
  assert.deepStrictEqual(listOf(weather, 'depends_on'), ['sot']);
  for (const line of deploy.split('\n').filter((l) => /^\s*docker compose pull\b/.test(l))) {
    assert.ok(line.trim().split(/\s+/).includes('weather'), `pull does not name weather: ${line.trim()}`);
  }
  assert.ok(deploy.includes('"Build and Push weather Docker Image"'), 'deploy.yml does not listen to the weather image');
});

test('main-website gets the token the DCS machine shows it', () => {
  assert.ok(listOf(service('main-website'), 'environment').includes('DCS_HOST_TOKEN=${DCS_HOST_TOKEN:-}'));
});

test('no nginx template routes to sot:3100', () => {
  const dir = path.join(repo, 'infra/nginx/templates');
  for (const f of fs.readdirSync(dir)) {
    assert.ok(!fs.readFileSync(path.join(dir, f), 'utf8').includes('sot:3100'), `${f} routes to sot:3100`);
  }
});

// crc-sync gets the theater and the mission time only from the SOT (docs/wip/DES-SSOT.md §6, phase 3).
test('crc-sync reaches the SOT at http://sot:3100 with its own key', () => {
  const env = listOf(service('crc-sync'), 'environment');
  assert.ok(env.includes('CRCSYNC_SOT_URL=http://sot:3100'), 'crc-sync needs CRCSYNC_SOT_URL');
  assert.ok(env.includes('SOT_KEY_CRC_SYNC=${SOT_KEY_CRC_SYNC:-}'), 'crc-sync needs SOT_KEY_CRC_SYNC');
});

test('crc-sync and sot share a network', () => {
  const sotNets = listOf(service('sot'), 'networks');
  const shared = listOf(service('crc-sync'), 'networks').filter((n) => sotNets.includes(n));
  assert.ok(shared.length > 0, 'crc-sync and sot share no network');
});

// Started, not service_healthy: crc-sync runs without the SOT and shows its absence (ADR 0167 rule 3).
test('crc-sync starts after sot without waiting for it to be healthy', () => {
  const sync = service('crc-sync');
  assert.deepStrictEqual(listOf(sync, 'depends_on'), ['sot']);
  assert.ok(!sync.some((l) => l.includes('service_healthy')), 'crc-sync must not wait for service_healthy');
});

test('sot reads the sim from the same DCS-gRPC host as crc-sync', () => {
  const env = listOf(service('sot'), 'environment');
  assert.ok(
    env.includes('SOT_DCS_GRPC_HOST=${CRCSYNC_DCS_GRPC_HOST:-server.sourcedcs.page:50051}'),
    'sot needs SOT_DCS_GRPC_HOST',
  );
});

test('crc-sync and sot send DCS-gRPC the same login token', () => {
  assert.ok(listOf(service('crc-sync'), 'environment').includes('CRCSYNC_DCS_GRPC_TOKEN=${CRCSYNC_DCS_GRPC_TOKEN:-}'));
  assert.ok(listOf(service('sot'), 'environment').includes('SOT_DCS_GRPC_TOKEN=${CRCSYNC_DCS_GRPC_TOKEN:-}'));
});

// Flight plans and bookings come from the SOT (docs/wip/DES-SSOT-P04.md §6): crc-sync no longer pulls them from the web.
test('crc-sync has no web pull env (CRCSYNC_SOURCEDCS_WEB_URL, FLIGHT_PLAN_SERVICE_TOKEN)', () => {
  const env = listOf(service('crc-sync'), 'environment');
  for (const name of ['CRCSYNC_SOURCEDCS_WEB_URL', 'FLIGHT_PLAN_SERVICE_TOKEN']) {
    assert.ok(!env.some((e) => e.startsWith(`${name}=`)), `crc-sync still sets ${name}`);
  }
});

test('main-website reaches the SOT at http://sot:3100 with its own key', () => {
  const env = listOf(service('main-website'), 'environment');
  assert.ok(env.includes('SOURCEDCS_SOT_URL=http://sot:3100'), 'main-website needs SOURCEDCS_SOT_URL');
  assert.ok(env.includes('SOT_KEY_SOURCEDCS_WEB=${SOT_KEY_SOURCEDCS_WEB:-}'), 'main-website needs SOT_KEY_SOURCEDCS_WEB');
});

test('main-website and sot share a network, and main-website starts after sot without waiting for health', () => {
  const web = service('main-website');
  const sotNets = listOf(service('sot'), 'networks');
  assert.ok(listOf(web, 'networks').some((n) => sotNets.includes(n)), 'main-website and sot share no network');
  assert.deepStrictEqual(listOf(web, 'depends_on'), ['sot']);
  assert.ok(!web.some((l) => l.includes('service_healthy')), 'main-website must not wait for service_healthy');
});

// The nightly backup (docs/wip/DES-SSOT-P04.md §5.4): the third-party postgres image, never pulled by the deploy, and a
// plain start order so a broken database never fails `docker compose up -d`.
test('sot-backup runs backup.sh in the postgres image, on internal only, with a mem_limit', () => {
  const b = service('sot-backup');
  assert.ok(b.some((l) => /^    image: postgres:17\.\d+-alpine@sha256:[0-9a-f]{64}$/.test(l)), 'sot-backup needs the pinned postgres 17 alpine image');
  assert.ok(b.includes('    command: ["sh", "/backup/backup.sh"]'), 'sot-backup needs command sh /backup/backup.sh');
  assert.deepStrictEqual(listOf(b, 'networks'), ['internal']);
  assert.deepStrictEqual(listOf(b, 'depends_on'), ['sot-postgres']);
  assert.ok(!b.some((l) => l.includes('service_healthy')), 'sot-backup must not wait for service_healthy');
  assert.ok(b.includes('    mem_limit: 64m'), 'sot-backup needs mem_limit: 64m');
  assert.ok(b.includes('    restart: unless-stopped'), 'sot-backup needs restart: unless-stopped');
  assert.ok(!keysOf(b).includes('ports'), 'sot-backup must not publish a port');
});

test('sot-backup mounts its script read-only and writes the dumps to the server backup folder', () => {
  const b = service('sot-backup');
  assert.deepStrictEqual(listOf(b, 'volumes'), ['./sot-backup:/backup:ro', '../backups/sot:/dumps']);
  const env = listOf(b, 'environment');
  for (const e of ['PGHOST=sot-postgres', 'PGUSER=sot', 'PGPASSWORD=${SOT_DB_PASSWORD}', 'PGDATABASE=sot']) {
    assert.ok(env.includes(e), `sot-backup needs ${e}`);
  }
});

test('no deploy pull names sot-backup', () => {
  const pulls = deploy.split('\n').filter((l) => /docker compose pull\b/.test(l) && !l.trim().startsWith('#'));
  for (const line of pulls) {
    assert.ok(!line.trim().split(/\s+/).includes('sot-backup'), `pull names sot-backup: ${line.trim()}`);
  }
});

// An app id exists only through its key in the SOT's environment (docs/wip/DES-SSOT-P05.md §5.2): admin sends the
// reference domains by hand and through the import, and atobrief reads them.
test('sot has the admin and atobrief keys', () => {
  const env = listOf(service('sot'), 'environment');
  assert.ok(env.includes('SOT_KEY_ADMIN=${SOT_KEY_ADMIN:-}'), 'sot needs SOT_KEY_ADMIN');
  assert.ok(env.includes('SOT_KEY_ATOBRIEF=${SOT_KEY_ATOBRIEF:-}'), 'sot needs SOT_KEY_ATOBRIEF');
});
