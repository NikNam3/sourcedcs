import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

/* docs/adr/0067 (decisions.md S-Q82). WsHub.broadcastEfspAlerts replaces the whole efsp-alerts state, so the message is
 * composed in exactly one place, or one producer erases another's slice. Only the conflict alert is left until stage 4
 * rebuilds conformance, the obligations and the airspace-entry alert on facts (1A); the one place stays.
 * createApp builds a whole service, so this reads src/app/monitors.js.
 */

const SERVER = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'app', 'monitors.js'), 'utf8');

test('app/monitors.js calls broadcastEfspAlerts on the hub in exactly one place, the compose function', () => {
  assert.equal(SERVER.match(/hubLink\.get\(\)\.broadcastEfspAlerts\(/g).length, 1);
  const fn = SERVER.match(/\n *function broadcastEfspAlerts\(\) \{[\s\S]*?\n  \}\n/);
  assert.ok(fn, 'the compose function exists');
  assert.match(fn[0], /hubLink\.get\(\)\.broadcastEfspAlerts\(/);
  for (const key of ['conflictAlert', 'conflictAlertFor', 'conflictAlertAs']) assert.match(fn[0], new RegExp(`${key}:`));
});
