// The place facts (STATE-MODEL-PLAN-S1 Task 8; docs/wip/DES-STATE-MODEL.md §5.10, §6.2, §6.4b; questions.md Q22):
// runwayStatus on a `runway` place (one physical runway, status belongs to the pavement), releaseSwitch on a runway end,
// suaStatus on an airspace. Every row carries its cite.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { factTable } from './helpers/flight-kit.mjs';
import { fixtureCtx } from './helpers/flight-lookups.mjs';

const require = createRequire(import.meta.url);
const { PLACE_FACTS } = require('../src/flight/facts/index.js');
const { newPlace, writeRecord, readRecord } = require('../src/flight/record.js');
const { emptyWorld } = require('../src/flight/engine/world.js');
const runwayStatus = require('../src/flight/facts/place/runway-status.js');
const releaseSwitch = require('../src/flight/facts/place/release-switch.js');
const suaStatus = require('../src/flight/facts/place/sua-status.js');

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

// An airspace whose using agency is OPS and controlling agency AP (fixture Positions), and one with no controlling
// agency (a prohibited area, sua.md: no controlling agency).
const AREA = 'R-7201';
const BARE = 'P-1';
function suaWorld() {
  const w = emptyWorld();
  w.places[AREA] = newPlace({ id: AREA, placeKind: 'airspace', facts: ['suaStatus'],
    values: { type: 'RESTRICTED', usingAgency: 'OPS', controllingAgency: 'AP', jointUse: true, boundaryExempt: false } });
  w.places[BARE] = newPlace({ id: BARE, placeKind: 'airspace', facts: ['suaStatus'],
    values: { type: 'PROHIBITED', usingAgency: 'OPS', controllingAgency: null, jointUse: false, boundaryExempt: false } });
  return w;
}
const on = (id) => ({ subjectId: id, world: suaWorld() });
const SUA = '14 CFR 73.15; 73.17; H208';
const ERAM = '7210.3 8-2-10; H208';

test('suaStatus: cold / pend / hot, release and recall by the using agency', (t) => factTable(t, suaStatus, [
  [ERAM, ['COLD', { releasedTo: null }], 'pend', {}, ['PEND', { releasedTo: null }], on(AREA)],
  [ERAM, ['PEND', { releasedTo: null }], 'pend', {}, 'BAD_TRANSITION', on(AREA)],
  [ERAM, ['HOT', { releasedTo: null }], 'pend', {}, 'BAD_TRANSITION', on(AREA)],
  [SUA, ['COLD', { releasedTo: null }], 'activate', {}, ['HOT', { releasedTo: null }], on(AREA)],
  [SUA, ['PEND', { releasedTo: null }], 'activate', {}, ['HOT', { releasedTo: null }], on(AREA)],
  [SUA, ['HOT', { releasedTo: null }], 'activate', {}, 'BAD_TRANSITION', on(AREA)],
  [SUA, ['HOT', { releasedTo: 'AP' }], 'deactivate', {}, ['COLD', { releasedTo: null }], on(AREA)],
  [SUA, ['PEND', { releasedTo: null }], 'deactivate', {}, ['COLD', { releasedTo: null }], on(AREA)],
  [SUA, ['COLD', { releasedTo: null }], 'deactivate', {}, 'BAD_TRANSITION', on(AREA)],
  [SUA, ['COLD', { releasedTo: null }], 'pend', { at: 5 }, 'BAD_ARGS', on(AREA)],
  // released to the controlling agency = returned (7110.65 9-3-1 c, 7400.2 21-1-8 a)
  ['14 CFR 73.15 (b); 9-3-1 c; H208', ['HOT', { releasedTo: null }], 'release', { to: 'AP' }, ['HOT', { releasedTo: 'AP' }], on(AREA)],
  ['14 CFR 73.15 (b); H208', ['HOT', { releasedTo: null }], 'release', { to: 'GC' }, 'BAD_ARGS', on(AREA)],
  ['14 CFR 73.15 (b); H208', ['HOT', { releasedTo: null }], 'release', {}, 'BAD_ARGS', on(AREA)],
  ['14 CFR 73.15 (b); H208', ['COLD', { releasedTo: null }], 'release', { to: 'AP' }, 'BAD_TRANSITION', on(AREA)],
  ['14 CFR 73.15 (b); H208', ['PEND', { releasedTo: null }], 'release', { to: 'AP' }, 'BAD_TRANSITION', on(AREA)],
  ['14 CFR 73.15 (b); 7400.2 21-2-5 note; H208', ['HOT', { releasedTo: null }], 'release', { to: 'AP' }, 'BAD_ARGS', on(BARE)],
  ['14 CFR 73.15 (b); H208', ['HOT', { releasedTo: null }], 'release', { to: 'AP' }, 'UNKNOWN_SUBJECT', on('R-NONE')],
  ['7400.2 23-1-5 b; H208', ['HOT', { releasedTo: 'AP' }], 'recall', {}, ['HOT', { releasedTo: null }], on(AREA)],
  ['7400.2 23-1-5 b; H208', ['HOT', { releasedTo: null }], 'recall', {}, 'BAD_TRANSITION', on(AREA)],
  ['7400.2 23-1-5 b; H208', ['PEND', { releasedTo: null }], 'recall', {}, 'BAD_TRANSITION', on(AREA)],
]));

test('suaStatus: writers (questions.md Q22: the booking is the schedule, so the world pends and activates too)', () => {
  const both = [{ by: 'usingAgency' }, { by: 'world' }];
  assert.deepEqual(suaStatus.writers, { pend: both, activate: both, deactivate: both, release: { by: 'usingAgency' },
    recall: { by: 'usingAgency' } });
  assert.deepEqual(suaStatus.initial(), { state: 'COLD', values: { releasedTo: null } });
  for (const kind of Object.keys(suaStatus.transitions)) assert.match(suaStatus.cites[kind], /H208/);
});

test('the three are registered place facts and live on their places', () => {
  assert.equal(PLACE_FACTS.runwayStatus, runwayStatus);
  assert.equal(PLACE_FACTS.releaseSwitch, releaseSwitch);
  assert.equal(PLACE_FACTS.suaStatus, suaStatus);
  const rwy = newPlace({ id: 'LTAG/05-23', placeKind: 'runway', values: { ends: ['LTAG/05', 'LTAG/23'] }, facts: ['runwayStatus'] });
  assert.deepEqual(rwy.facts.runwayStatus, { state: 'OPEN', values: {}, version: 0 });
  const end = newPlace({ id: 'LTAG/05', placeKind: 'runwayEnd', facts: ['releaseSwitch'] });
  assert.deepEqual(end.facts.releaseSwitch, { state: 'AUTO', values: {}, version: 0 });
  const back = readRecord(JSON.parse(JSON.stringify(writeRecord(suaWorld().places[AREA]))));
  assert.deepEqual(back.facts.suaStatus, { state: 'COLD', values: { releasedTo: null }, version: 0 });
  // each place fact lives on its own kind of place, made or read (DES §5.10; final review 1 #7)
  assert.throws(() => newPlace({ id: 'LTAG/05-23', placeKind: 'runway', values: { ends: ['LTAG/05'] }, facts: ['suaStatus'] }), /suaStatus.*runway/);
  assert.throws(() => newPlace({ id: 'LTAG/05', placeKind: 'runwayEnd', facts: ['runwayStatus'] }), /runwayStatus.*runwayEnd/);
  const wrong = JSON.parse(JSON.stringify(writeRecord(end)));
  wrong.facts.suaStatus = { v: 1, state: 'COLD', values: { releasedTo: null }, version: 0 };
  assert.match(readRecord(wrong).error, /suaStatus.*runwayEnd/);
});

test('persist checks refuse a stored shape the machine cannot make', () => {
  assert.notEqual(runwayStatus.persist.check({ state: 'OPEN', values: { suspension: 'WORKS' } }), null);
  assert.notEqual(releaseSwitch.persist.check({ state: 'AUTO', values: { x: 1 } }), null);
  assert.notEqual(suaStatus.persist.check({ state: 'COLD', values: { releasedTo: 'AP' } }), null);
  assert.notEqual(suaStatus.persist.check({ state: 'HOT', values: {} }), null);
  assert.equal(suaStatus.persist.check({ state: 'HOT', values: { releasedTo: 'AP' } }), null);
  assert.ok(fixtureCtx());
});
