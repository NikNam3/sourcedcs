'use strict';
// The app containers report their own health (docs/wip/DES-NIXOS.md §12), so the host's sourcedcs-health sees an
// app that runs but no longer answers. Run: node --test infra/tests/*.test.js. Reads the compose file as text.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const compose = fs.readFileSync(path.join(__dirname, '..', 'docker-compose.yml'), 'utf8');

function service(name) {
  const lines = compose.split('\n');
  const start = lines.indexOf(`  ${name}:`);
  assert.notStrictEqual(start, -1, `compose has no service ${name}`);
  const out = [];
  for (const line of lines.slice(start + 1)) {
    if (/^ {2}\S/.test(line) || /^\S/.test(line)) break;
    out.push(line);
  }
  return out.join('\n');
}

for (const [name, port, route] of [
  ['main-website', 7000, '/api/health'],
  ['atobrief', 4000, '/'],
  ['crc-sync', 3000, '/js/config.js'],
]) {
  test(`${name} has a health check on ${route}`, () => {
    const s = service(name);
    assert.ok(
      s.includes(`      test: ["CMD", "wget", "-q", "-O", "/dev/null", "http://127.0.0.1:${port}${route}"]`),
      `${name} has no wget health check on ${port}${route}`,
    );
    assert.match(s, /^ {6}interval: 30s$/m);
    assert.match(s, /^ {6}retries: 3$/m);
    assert.match(s, /^ {6}start_period: 30s$/m);
  });
}

test('every service comes back after a reboot (a restart policy)', () => {
  // The rehearsal VM's reboot (DES-NIXOS §13) left certbot down: it had none, and certificates stopped renewing.
  const block = compose.slice(compose.indexOf('\nservices:\n'), compose.search(/\n(volumes|networks):\n/));
  const names = block.split('\n').filter((l) => /^ {2}[a-z0-9-]+:$/.test(l)).map((l) => l.trim().slice(0, -1));
  assert.ok(names.length > 10, `found only ${names.length} services`);
  const missing = names.filter((n) => !/^ {4}restart: (unless-stopped|always)$/m.test(service(n)));
  assert.deepStrictEqual(missing, [], `no restart policy: ${missing.join(', ')}`);
});

test('nginx waits for nobody, so one sick service cannot take every site down', () => {
  // In the rehearsal (DES-NIXOS §13) an unhealthy MariaDB kept casdoor and the wiki from starting, and nginx, which
  // waited for them, with them: perf, ato and the main site went down too. nginx resolves each upstream per request
  // (resolver 127.0.0.11, proxy_pass http://$upstream), so it starts fine before any of them.
  assert.doesNotMatch(service('nginx'), /^ {4}depends_on:/m);
  const conf = fs.readFileSync(path.join(__dirname, '..', 'nginx', 'templates', 'default.conf.template'), 'utf8');
  assert.match(conf, /^resolver 127\.0\.0\.11 /m);
  assert.doesNotMatch(conf, /proxy_pass http:\/\/[a-z]/, 'a literal upstream name fails nginx at start when it is down');
});

