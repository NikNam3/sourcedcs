'use strict';
// The simulated pilots' text to speech in the stack (crc-sync docs/adr/0196): only crc-sync reaches it, it cannot get out, it
// takes little of the server, and nothing depends on it. Run: node --test infra/tests/*.test.js. Reads the files as text.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const repo = path.join(__dirname, '..', '..');
const compose = fs.readFileSync(path.join(repo, 'infra/docker-compose.yml'), 'utf8');
const deploy = fs.readFileSync(path.join(repo, '.github/workflows/deploy.yml'), 'utf8');

/** The lines under `  <name>:`, comments dropped. */
function block(name) {
  const lines = compose.split('\n').filter((l) => !l.trim().startsWith('#'));
  const start = lines.indexOf(`  ${name}:`);
  assert.notStrictEqual(start, -1, `compose has no ${name}`);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => /^ {0,2}\S/.test(l));
  return rest.slice(0, end).join('\n');
}
/** The list items of a service key. */
const namesUnder = (text, key) => [...(new RegExp(`^ {4}${key}:\\n((?: {6}- .+\\n?)+)`, 'm').exec(text)?.[1] ?? '').matchAll(/- (.+)/g)].map((m) => m[1]);
const services = [...compose.slice(compose.indexOf('\nservices:'), compose.indexOf('\nnetworks:')).matchAll(/^ {2}([\w-]+):$/gm)].map((m) => m[1]);

test('piper and crc-sync alone are on a network without a way out', () => {
  assert.match(block('voices'), /^ {4}internal: true/m);
  assert.deepStrictEqual(services.filter((s) => namesUnder(block(s), 'networks').includes('voices')).sort(), ['crc-sync', 'piper']);
  assert.deepStrictEqual(namesUnder(block('piper'), 'networks'), ['voices']);
  assert.doesNotMatch(block('piper'), /^ {4}(ports|environment|env_file|volumes):/m);
});

test('piper is bounded and has a health check; nothing waits for it', () => {
  for (const key of ['mem_limit: 512m', 'cpu_shares: 128', 'read_only: true', 'healthcheck:']) assert.ok(block('piper').includes(`    ${key}`), key);
  assert.deepStrictEqual(services.filter((s) => namesUnder(block(s), 'depends_on').includes('piper')), []);
});

test('crc-sync asks it by default, and an empty value turns the voices off', () => {
  // `-`, not `:-`: with `:-` an empty value in infra/.env would be the default again.
  assert.ok(namesUnder(block('crc-sync'), 'environment').includes('CRCSYNC_PIPER_URL=${CRCSYNC_PIPER_URL-http://piper:5000}'));
});

test('the deploy pulls the piper image and listens to its workflow', () => {
  const pulls = deploy.split('\n').filter((l) => /^\s*docker compose pull\b/.test(l));
  assert.ok(pulls.length >= 2);
  for (const line of pulls) assert.ok(line.trim().split(/\s+/).includes('piper'), line.trim());
  const name = /^name: (.+)$/m.exec(fs.readFileSync(path.join(repo, '.github/workflows/piper-docker.yml'), 'utf8'))[1];
  assert.ok(deploy.includes(`"${name}"`));
});

test('the image takes its models from one revision, each checked', () => {
  const docker = fs.readFileSync(path.join(repo, 'piper/Dockerfile'), 'utf8');
  const models = [...docker.matchAll(/^ADD .*--checksum=sha256:[0-9a-f]{64} \\\n\s+https:\/\/huggingface\.co\/rhasspy\/piper-voices\/resolve\/([0-9a-f]{40})\/\S+\/([\w-]+)\.onnx(\.json)? /gm)];
  assert.strictEqual(models.length, 4);
  assert.strictEqual(new Set(models.map((m) => m[1])).size, 1);
  assert.strictEqual((docker.match(/^ADD /gm) ?? []).length, 4);
  // What crc-sync asks for is what the image has.
  const voices = JSON.parse(fs.readFileSync(path.join(repo, 'crc-sync/config/voices.json'), 'utf8'));
  assert.deepStrictEqual([voices.civil.model, voices.military.model].sort(), [...new Set(models.map((m) => m[2]))].sort());
  const sounds = /^SOUNDS\b.*= \{(.+)\}$/m.exec(fs.readFileSync(path.join(repo, 'piper/sound.py'), 'utf8'))[1];
  for (const { sound } of [voices.civil, voices.military]) assert.ok(sounds.includes(`"${sound}":`), sound);
});
