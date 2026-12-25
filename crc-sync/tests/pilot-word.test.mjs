// The word every transition has for a simulated pilot (src/flight/pilot-word.js, docs/adr/0214), and what CANNOT does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { demo, lamp } from './helpers/flight-kit-fakes.mjs';

const require = createRequire(import.meta.url);
const { checkPilotTable, pilotWord } = require('../src/flight/pilot-word.js');
const { registry } = require('../src/flight/fact-kit.js');
const { FLIGHT_FACTS } = require('../src/flight/facts/index.js');
const { RELATIONS } = require('../src/flight/relations/index.js');

test('start-up stops on a transition without its word', () => {
  assert.throws(() => checkPilotTable('speed', { assign: 'FLIES' }, ['assign', 'resume']), /speed.*resume/);
  assert.throws(() => checkPilotTable('speed', { assign: 'MAYBE' }, ['assign']), /speed.*assign.*MAYBE/);
  assert.throws(() => checkPilotTable('speed', { assign: 'FLIES', go: 'SAYS' }, ['assign']), /speed.*go/);
  assert.throws(() => registry('flight', [demo]), /demo.*pilot/);
  assert.doesNotThrow(() => registry('place', [lamp]));
});

test('the words are the design\'s', () => {
  const word = (fact, kind, args = {}) => pilotWord(FLIGHT_FACTS[fact], kind, args, { lookups: {} });
  assert.equal(word('vertical', 'restrict'), 'FLIES');
  assert.equal(word('vertical', 'expect'), 'SAYS');
  assert.equal(word('vertical', 'climbVia'), 'CANNOT');
  assert.equal(word('frequency', 'send', { mode: 'STAYS' }), 'NOTHING');
  assert.equal(word('frequency', 'send', { mode: 'CONTACT' }), 'SAYS');
  const rel = (kind, k, args, role, rule) => pilotWord(RELATIONS[kind], k, args, { role, lookups: { airspace: () => ({ rule }) } });
  assert.equal(rel('visualSep', 'apply', { by: 'pilot' }, 'flight'), 'CANNOT');
  assert.equal(rel('visualSep', 'apply', { by: 'pilot' }, 'traffic'), 'NOTHING');
  assert.equal(rel('visualSep', 'apply', { by: 'tower' }, 'flight'), 'NOTHING');
  assert.equal(rel('follow', 'issue', {}, 'follower'), 'CANNOT');
  assert.equal(rel('follow', 'issue', {}, 'traffic'), 'NOTHING');
  assert.equal(rel('airspaceEntry', 'grant', { airspace: 'IR141' }, 'flight', 'IR'), 'CANNOT');
  assert.equal(rel('airspaceEntry', 'grant', { airspace: 'MOAE' }, 'flight', 'BLOCK'), 'NOTHING');
});
