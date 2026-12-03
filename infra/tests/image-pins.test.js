// Every third-party image is pinned to an exact version and its digest (docs/wip/DES-NIXOS.md, R1). A moving tag
// (`latest`, `nginx:alpine`, `mariadb:11`) changes only when someone runs a bare `docker compose pull` or a fresh
// server pulls it, and then it changes under data an older version wrote. Our own images (ghcr.io/niknam3, and the
// `${...}` overrides the deploy sets) move on purpose and are not checked here.
// Run: node --test infra/tests/*.test.js. Reads the files as text, like sot-compose.test.js.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const repo = path.join(__dirname, '..', '..');
const compose = fs.readFileSync(path.join(repo, 'infra/docker-compose.yml'), 'utf8');
const dockerfile = fs.readFileSync(path.join(repo, 'infra/mediawiki/Dockerfile'), 'utf8');

// [service, image] for every `image:` line, the service being the last `  <name>:` line above it.
function images() {
  const out = [];
  let service = null;
  for (const line of compose.split('\n')) {
    const s = line.match(/^  ([\w-]+):\s*$/);
    if (s) service = s[1];
    const i = line.match(/^\s+image:\s*(\S+)\s*$/);
    if (i) out.push([service, i[1].replace(/^["']|["']$/g, '')]);
  }
  return out;
}

const thirdParty = () => images().filter(([, img]) => !img.startsWith('ghcr.io/niknam3/') && !img.startsWith('${'));

test('every third-party image has an exact tag and a digest', () => {
  const found = thirdParty();
  assert.ok(found.length >= 6, `expected at least 6 third-party images, found ${found.length}`);
  for (const [service, img] of found) {
    const m = img.match(/^([\w./-]+):([\w.-]+)@sha256:[0-9a-f]{64}$/);
    assert.ok(m, `${service}: ${img} is not <name>:<tag>@sha256:<digest>`);
    const tag = m[2];
    assert.notStrictEqual(tag, 'latest', `${service}: tag latest`);
    assert.ok(!/^v?\d+(-alpine)?$/.test(tag), `${service}: ${tag} is only a major version`);
    assert.ok(!/^(alpine|stable|mainline)$/.test(tag), `${service}: ${tag} is a moving tag`);
  }
});

test('sot-postgres and sot-backup use the same postgres image', () => {
  const byService = Object.fromEntries(images());
  assert.ok(byService['sot-postgres'], 'no sot-postgres image');
  assert.strictEqual(byService['sot-backup'], byService['sot-postgres']);
});

test('the wiki image is built from a patch release and pinned add-ons', () => {
  assert.match(dockerfile, /^FROM mediawiki:\d+\.\d+\.\d+$/m);
  assert.ok(!dockerfile.includes('heads/main'), 'an add-on is fetched from a moving main branch');
});
