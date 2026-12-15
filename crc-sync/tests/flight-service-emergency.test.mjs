// The VFR service and emergency facts (STATE-MODEL-PLAN-S1 Task 4; docs/wip/DES-STATE-MODEL.md §5.2 vfrService,
// emergency). Every row quotes its paragraph; inputs are deep-frozen by factTable.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { factTable } from './helpers/flight-kit.mjs';
import { grammarTable, withFlight } from './helpers/flight-grammar-table.mjs';

const require = createRequire(import.meta.url);
const vfrService = require('../src/flight/facts/vfr-service.js');
const emergency = require('../src/flight/facts/emergency.js');
const serviceGrammar = require('../src/flight/grammar/vfr-service.js');
const emergencyGrammar = require('../src/flight/grammar/emergency.js');
const { FLIGHT_FACTS } = require('../src/flight/facts/index.js');

const OUT = { remainOutside: false };
const HELD_OUT = { remainOutside: true };

test('vfrService: initial NONE, the transition table', (t) => {
  assert.deepEqual(vfrService.initial(), { state: 'NONE', values: OUT });
  factTable(t, vfrService, [
    ['AIM 4-1-15', ['NONE', OUT], 'provide', { service: 'FLIGHT_FOLLOWING' }, ['FLIGHT_FOLLOWING', OUT]],
    ['AIM 4-1-15', ['NONE', OUT], 'provide', { service: 'CLASS_C' }, ['CLASS_C', OUT]],
    ['AIM 4-1-15', ['FLIGHT_FOLLOWING', OUT], 'provide', { service: 'CLASS_B' }, ['CLASS_B', OUT]],
    ['AIM 4-1-15', ['CLASS_C', OUT], 'provide', { service: 'TOWER' }, ['TOWER', OUT]],
    ['AIM 4-1-15; questions.md Q4 a (with args: a new instruction)', ['CLASS_C', OUT], 'provide', { service: 'CLASS_C' },
      ['CLASS_C', OUT]],
    ['AIM 4-1-15; 7-8-4 (service lifts "remain outside")', ['NONE', HELD_OUT], 'provide', { service: 'CLASS_C' },
      ['CLASS_C', OUT]],
    ['AIM 4-1-15', ['NONE', OUT], 'provide', { service: 'NONE' }, 'BAD_ARGS'],
    ['AIM 4-1-15', ['NONE', OUT], 'provide', {}, 'BAD_ARGS'],
    ['5-1-9 a', ['FLIGHT_FOLLOWING', OUT], 'terminate', {}, ['NONE', OUT]],
    ['5-1-9 b', ['TOWER', HELD_OUT], 'terminate', {}, ['NONE', OUT]],
    ['5-1-9; questions.md Q4 a', ['NONE', OUT], 'terminate', {}, 'BAD_TRANSITION'],
    ['3-1-13, 7-8-4', ['NONE', OUT], 'remainOutside', {}, ['NONE', HELD_OUT]],
    ['3-1-13, 7-8-4', ['FLIGHT_FOLLOWING', OUT], 'remainOutside', {}, ['FLIGHT_FOLLOWING', HELD_OUT]],
    ['3-1-13, 7-8-4; questions.md Q4 a', ['NONE', HELD_OUT], 'remainOutside', {}, 'BAD_TRANSITION'],
    ['3-1-13, 7-8-4; questions.md Q4 b', ['NONE', OUT], 'remainOutside', { until: 'later' }, 'BAD_ARGS'],
  ]);
});

test('vfrService: writers (DES §5.6)', () => {
  assert.deepEqual(vfrService.writers.provide, { by: 'controlHolder' });
  assert.deepEqual(vfrService.writers.terminate, [{ by: 'controlHolder' }, { by: 'world' }]);
  assert.deepEqual(vfrService.writers.remainOutside, { by: 'controlHolder' });
  assert.match(vfrService.cites.terminate, /5-1-9/);
});

const serviceIs = (state) => withFlight({ vfrService: { state, values: { remainOutside: false } } });
const emergencyIs = (state) => withFlight({ emergency: { state, values: {} } });

test('vfrService: the grammar', (t) => {
  grammarTable(t, serviceGrammar, [
    ['AIM 4-1-15', 'FF', { kind: 'provide', args: { service: 'FLIGHT_FOLLOWING' } }],
    ['local (AIM 4-1-15)', 'CLC', { kind: 'provide', args: { service: 'CLASS_C' } }],
    ['local (AIM 4-1-15)', 'clb', { kind: 'provide', args: { service: 'CLASS_B' } }],
    ['5-1-9 a', 'X FF', { kind: 'terminate', args: {} }, serviceIs('FLIGHT_FOLLOWING')],
    ['5-1-9 a', 'X CLC', { kind: 'terminate', args: {} }, serviceIs('CLASS_C')],
    ['5-1-9 a', 'X CLB', { kind: 'terminate', args: {} }, serviceIs('CLASS_B')],
    ['5-1-9 a (X names what it ends)', 'X FF', 'BAD_ARGS', serviceIs('CLASS_C')],
    ['local (3-1-13, 7-8-4)', 'ROS', { kind: 'remainOutside', args: {} }],
    ['local', 'FF NOW', 'BAD_ARGS'],
  ]);
  assert.equal(serviceGrammar.fact, 'vfrService');
});

const NORMAL = { cause: null, declaredBy: null };

test('emergency: initial NORMAL, the transition table', (t) => {
  assert.deepEqual(emergency.initial(), { state: 'NORMAL', values: NORMAL });
  factTable(t, emergency, [
    ['2-1-8, 2-3-4', ['NORMAL', NORMAL], 'minimumFuel', {}, ['MINIMUM_FUEL', { cause: null, declaredBy: 'pilot' }]],
    ['2-1-8, 2-3-4; questions.md Q4 a', ['MINIMUM_FUEL', { cause: null, declaredBy: 'pilot' }], 'minimumFuel', {},
      'BAD_TRANSITION'],
    ['2-1-8 (minimum fuel is not an emergency; it does not lower one)', ['DISTRESS', { cause: null, declaredBy: 'pilot' }],
      'minimumFuel', {}, 'BAD_TRANSITION'],
    ['10-2-5 a', ['NORMAL', NORMAL], 'declare', { level: 'URGENCY', by: 'pilot' },
      ['URGENCY', { cause: null, declaredBy: 'pilot' }]],
    ['10-2-5 a, 10-1-1 c', ['MINIMUM_FUEL', { cause: null, declaredBy: 'pilot' }], 'declare',
      { level: 'DISTRESS', by: 'personnel' }, ['DISTRESS', { cause: null, declaredBy: 'personnel' }]],
    ['10-2-5 a; questions.md Q4 a', ['DISTRESS', { cause: '7700', declaredBy: 'transponder' }], 'declare',
      { level: 'DISTRESS', by: 'pilot' }, ['DISTRESS', { cause: null, declaredBy: 'pilot' }]],
    ['10-2-5 a', ['NORMAL', NORMAL], 'declare', { level: 'MINIMUM_FUEL', by: 'pilot' }, 'BAD_ARGS'],
    ['10-2-5 a', ['NORMAL', NORMAL], 'declare', { level: 'URGENCY', by: 'tower' }, 'BAD_ARGS'],
    ['10-2-5 a', ['NORMAL', NORMAL], 'declare', { level: 'URGENCY' }, 'BAD_ARGS'],
    ['10-2-5 e, 5-2-3', ['NORMAL', NORMAL], 'squawk', { code: '7700' }, ['DISTRESS', { cause: '7700', declaredBy: 'transponder' }]],
    ['10-2-5 e, 5-2-5, 10-2-6', ['URGENCY', { cause: null, declaredBy: 'pilot' }], 'squawk', { code: '7500' },
      ['DISTRESS', { cause: '7500', declaredBy: 'transponder' }]],
    ['5-2-4 (7600 is lost communications: frequency lost, never an empty change here; mid review B6)',
      ['URGENCY', { cause: null, declaredBy: 'pilot' }], 'squawk', { code: '7600' }, 'BAD_ARGS'],
    ['10-2-5 e, 5-2-3, 5-2-5', ['NORMAL', NORMAL], 'squawk', { code: '1200' }, 'BAD_ARGS'],
    ['10-2-5 e, 5-2-3', ['NORMAL', NORMAL], 'squawk', { code: 7700 }, 'BAD_ARGS'],
    ['10-3-1 b', ['NORMAL', NORMAL], 'lostContact', {}, ['DISTRESS', { cause: 'lostContact', declaredBy: 'system' }]],
    ['10-3-1 b', ['URGENCY', { cause: null, declaredBy: 'pilot' }], 'lostContact', {}, ['DISTRESS', { cause: 'lostContact' }]],
    ['10-3-1 b; questions.md Q4 a', ['DISTRESS', { cause: null, declaredBy: 'pilot' }], 'lostContact', {}, 'BAD_TRANSITION'],
    ['10-1-1', ['DISTRESS', { cause: '7700', declaredBy: 'transponder' }], 'end', {}, ['NORMAL', NORMAL]],
    ['10-1-1', ['MINIMUM_FUEL', { cause: null, declaredBy: 'pilot' }], 'end', {}, ['NORMAL', NORMAL]],
    ['10-1-1; questions.md Q4 a', ['NORMAL', NORMAL], 'end', {}, 'BAD_TRANSITION'],
  ]);
});

test('emergency: writers (DES §5.6) and its values check (DES §5.9)', () => {
  for (const k of ['minimumFuel', 'declare', 'end']) assert.deepEqual(emergency.writers[k], { by: 'anyPosition' }, k);
  for (const k of ['squawk', 'lostContact']) assert.deepEqual(emergency.writers[k], { by: 'world' }, k);
  assert.match(emergency.persist.check({ state: 'DISTRESS', values: { cause: null, declaredBy: 'atc' } }), /declaredBy/);
  assert.equal(emergency.persist.check({ state: 'DISTRESS', values: { cause: '7700', declaredBy: 'transponder' } }), null);
});

test('emergency: the grammar', (t) => {
  grammarTable(t, emergencyGrammar, [
    ['local (2-1-8)', 'MINFUEL', { kind: 'minimumFuel', args: {} }],
    ['local (10-2-5 a: urgency)', 'PAN', { kind: 'declare', args: { level: 'URGENCY', by: 'pilot' } }],
    ['local (10-2-5 a: distress)', 'mayday', { kind: 'declare', args: { level: 'DISTRESS', by: 'pilot' } }],
    ['local (10-2-5 a 2, 10-1-1 c: facility personnel)', 'MAYDAY ATC', { kind: 'declare', args: { level: 'DISTRESS', by: 'personnel' } }],
    ['local (10-1-1 c)', 'PAN ATC', { kind: 'declare', args: { level: 'URGENCY', by: 'personnel' } }],
    ['local (10-1-1)', 'X MAYDAY', { kind: 'end', args: {} }, emergencyIs('DISTRESS')],
    ['local (10-1-1)', 'X PAN', { kind: 'end', args: {} }, emergencyIs('URGENCY')],
    ['2-1-8', 'X MINFUEL', { kind: 'end', args: {} }, emergencyIs('MINIMUM_FUEL')],
    ['local (X names what it ends)', 'X PAN', 'BAD_ARGS', emergencyIs('DISTRESS')],
    ['local', 'PAN PAN', 'BAD_ARGS'],
    ['local', 'X PAN ATC', 'BAD_ARGS'],
  ]);
  assert.equal(emergencyGrammar.fact, 'emergency');
});

test('vfrService and emergency are registered flight facts', () => {
  assert.equal(FLIGHT_FACTS.vfrService, vfrService);
  assert.equal(FLIGHT_FACTS.emergency, emergency);
});
