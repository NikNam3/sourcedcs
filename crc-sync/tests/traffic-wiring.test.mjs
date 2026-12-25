// The overflights' parts meet in the two stores and nowhere else (docs/adr/0194; the plan's Wiring).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const SRC = path.join(import.meta.dirname, '../src');
const codeOf = (file) => fs.readFileSync(path.join(SRC, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const filesIn = (dir) => fs.readdirSync(path.join(SRC, dir)).filter(f => f.endsWith('.js')).map(f => `${dir}/${f}`);
const requiresOf = (file) => [...codeOf(file).matchAll(/require\('(\.[^']+)'\)/g)]
  .map(m => path.posix.join(path.posix.dirname(file), m[1]));

test('automation and traffic never require each other; both write strips through commands only, but for the fleet\'s LEFT_AREA', () => {
  const [traffic, automation] = [filesIn('traffic'), filesIn('automation')];
  assert.ok(traffic.length > 0 && automation.length > 0);
  for (const file of traffic) assert.ok(!requiresOf(file).some(r => r.startsWith('automation')), file);
  for (const file of automation) assert.ok(!requiresOf(file).some(r => r.startsWith('traffic')), file);
  const writers = [...traffic, ...automation].filter(f => /\bstore\.(apply|enter|undo|view)\b/.test(codeOf(f)));
  assert.deepEqual(writers, ['traffic/fleet.js']);
  const typists = [...traffic, ...automation].filter(f => /\bcommands\.\w+\(/.test(codeOf(f)));
  assert.deepEqual(typists.sort(), ['automation/index.js', 'traffic/make-flight.js']);
});

test('nothing there acts inside a store\'s change, reads a clock or draws a number of its own', () => {
  for (const file of [...filesIn('traffic'), ...filesIn('automation')]) {
    assert.doesNotMatch(codeOf(file), /onChange\(|Date\.now|new Date\(\)|Math\.random|setInterval|setTimeout/, file);
  }
});

test('one file puts them together', () => {
  const app = filesIn('app').filter(f => requiresOf(f).some(r => r.startsWith('traffic/') || r.startsWith('automation')));
  assert.deepEqual(app, ['app/traffic-wiring.js']);
});
