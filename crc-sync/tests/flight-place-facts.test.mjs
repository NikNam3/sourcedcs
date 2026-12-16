// The place facts (STATE-MODEL-PLAN-S1 Task 8; docs/wip/DES-STATE-MODEL.md §5.10, §6.2, §6.4b; questions.md Q22):
// runwayStatus on a `runway` place (one physical runway, status belongs to the pavement), releaseSwitch on a runway end.
// Every row carries its cite.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { factTable } from './helpers/flight-kit.mjs';
import { fixtureCtx } from './helpers/flight-lookups.mjs';

const require = createRequire(import.meta.url);
const { PLACE_FACTS } = require('../src/flight/facts/index.js');
const { newPlace, writeRecord, readRecord } = require('../src/flight/record.js');
const runwayStatus = require('../src/flight/facts/place/runway-status.js');
const releaseSwitch = require('../src/flight/facts/place/release-switch.js');

const RWY = 'local (ADR 0061, ADR 0068; EFSP guide §9.7 rules 1-2)';

test('runwayStatus: today\'s table, rule 2 enforced by the missing edges', (t) => factTable(t, runwayStatus, [
  [RWY, ['OPEN'], 'set', { status: 'CLOSED' }, ['CLOSED']],
  [RWY, ['OPEN'], 'set', { status: 'SUSPENDED_WORKS' }, ['SUSPENDED_WORKS']],
  [RWY, ['OPEN'], 'set', { status: 'SUSPENDED_INSPECTION' }, ['SUSPENDED_INSPECTION']],
  [RWY, ['CLOSED'], 'set', { status: 'OPEN' }, ['OPEN']],
  [RWY, ['SUSPENDED_WORKS'], 'set', { status: 'SUSPENDED_INSPECTION' }, ['SUSPENDED_INSPECTION']],
  [RWY, ['SUSPENDED_INSPECTION'], 'set', { status: 'OPEN' }, ['OPEN']],
  // rule 2: works end only through an inspection
  [RWY, ['SUSPENDED_WORKS'], 'set', { status: 'OPEN' }, 'BAD_TRANSITION'],
  // suspend -> close -> open would skip the inspection
  [RWY, ['SUSPENDED_WORKS'], 'set', { status: 'CLOSED' }, 'BAD_TRANSITION'],
  [RWY, ['SUSPENDED_INSPECTION'], 'set', { status: 'CLOSED' }, 'BAD_TRANSITION'],
  [RWY, ['CLOSED'], 'set', { status: 'SUSPENDED_WORKS' }, 'BAD_TRANSITION'],
  [RWY, ['OPEN'], 'set', { status: 'OPEN' }, 'BAD_TRANSITION'],
  [RWY, ['OPEN'], 'set', { status: 'BROKEN' }, 'BAD_ARGS'],
  [RWY, ['OPEN'], 'set', {}, 'BAD_ARGS'],
  [RWY, ['OPEN'], 'set', { status: 'CLOSED', end: 'LTAG/05' }, 'BAD_ARGS'],
]));

test('runwayStatus: writer is the runway owner, initial OPEN', () => {
  assert.deepEqual(runwayStatus.writers.set, { by: 'runwayOwner' });
  assert.deepEqual(runwayStatus.initial(), { state: 'OPEN', values: {} });
});

test('releaseSwitch: set by the release owner, revert by the world (H189)', (t) => factTable(t, releaseSwitch, [
  ['4-3-4; H202', ['AUTO'], 'set', { mode: 'REQUIRED' }, ['REQUIRED']],
  ['4-3-4; H202', ['REQUIRED'], 'set', { mode: 'AUTO' }, ['AUTO']],
  // a kind with args re-entering its state is a new entry (questions.md Q4 a)
  ['4-3-4; H202', ['REQUIRED'], 'set', { mode: 'REQUIRED' }, ['REQUIRED']],
  ['4-3-4; H202', ['AUTO'], 'set', { mode: 'ON_REQ' }, 'BAD_ARGS'],
  ['4-3-4; H202', ['AUTO'], 'set', {}, 'BAD_ARGS'],
  ['H189', ['REQUIRED'], 'revert', {}, ['AUTO']],
  ['H189', ['AUTO'], 'revert', {}, 'BAD_TRANSITION'],
  ['H189', ['REQUIRED'], 'revert', { mode: 'AUTO' }, 'BAD_ARGS'],
]));

test('releaseSwitch: writers and initial', () => {
  assert.deepEqual(releaseSwitch.writers, { set: { by: 'releaseOwner' }, revert: { by: 'world' } });
  assert.deepEqual(releaseSwitch.initial(), { state: 'AUTO', values: {} });
});

test('the two are registered place facts and live on their places', () => {
  assert.equal(PLACE_FACTS.runwayStatus, runwayStatus);
  assert.equal(PLACE_FACTS.releaseSwitch, releaseSwitch);
  const rwy = newPlace({ id: 'LTAG/05-23', placeKind: 'runway', values: { ends: ['LTAG/05', 'LTAG/23'] }, facts: ['runwayStatus'] });
  assert.deepEqual(rwy.facts.runwayStatus, { state: 'OPEN', values: {}, version: 0 });
  const end = newPlace({ id: 'LTAG/05', placeKind: 'runwayEnd', facts: ['releaseSwitch'] });
  assert.deepEqual(end.facts.releaseSwitch, { state: 'AUTO', values: {}, version: 0 });
  const back = readRecord(JSON.parse(JSON.stringify(writeRecord(end))));
  assert.deepEqual(back.facts.releaseSwitch, end.facts.releaseSwitch);
  // each place fact lives on its own kind of place, made or read (DES §5.10; final review 1 #7)
  assert.throws(() => newPlace({ id: 'LTAG/05-23', placeKind: 'runway', values: { ends: ['LTAG/05'] }, facts: ['releaseSwitch'] }), /releaseSwitch.*runway/);
  assert.throws(() => newPlace({ id: 'LTAG/05', placeKind: 'runwayEnd', facts: ['runwayStatus'] }), /runwayStatus.*runwayEnd/);
  const wrong = JSON.parse(JSON.stringify(writeRecord(end)));
  wrong.facts.runwayStatus = { v: 1, state: 'OPEN', values: {}, version: 0 };
  assert.match(readRecord(wrong).error, /runwayStatus.*runwayEnd/);
});

test('persist checks refuse a stored shape the machine cannot make', () => {
  assert.notEqual(runwayStatus.persist.check({ state: 'OPEN', values: { suspension: 'WORKS' } }), null);
  assert.notEqual(releaseSwitch.persist.check({ state: 'AUTO', values: { x: 1 } }), null);
  assert.ok(fixtureCtx());
});
