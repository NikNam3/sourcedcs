// The PAR approach values, a place fact of a runway end with a PAR (V26-PLAN-PAR Task 2; docs/adr/0190; H153): the
// transition table with par-values.js's limits, the writer `fieldRole` (the PAR of the end's field), the words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { factTable } from './helpers/flight-kit.mjs';
import { fixtureLookups, fixtureCtx, INCIRLIK_ROLES } from './helpers/flight-lookups.mjs';

const require = createRequire(import.meta.url);
const parApproach = require('../src/flight/facts/place/par-approach.js');
const { PLACE_FACTS } = require('../src/flight/facts/index.js');
const { newPlace } = require('../src/flight/record.js');
const { evaluateRule } = require('../src/flight/writer-rules.js');
const { parseEntry } = require('../src/flight/grammar/index.js');
const { ROLES } = require('../src/efsp/authority/roles.js');
const { emptyWorld } = require('../src/flight/engine/world.js');
const { reasonText } = require('../src/flight/options-reason.js');

const C = 'H153; ADR 0190 (the PAR controller sets the approach values)';
const NONE = { tdzeFt: null, tchFt: null, dhFt: null, gpaDeg: null };

test('parApproach: set and reset, the limits par-values.js gives (ADR 0130 ranges)', (t) => factTable(t, parApproach, [
  [C, ['DEFAULTS', NONE], 'set', { field: 'gpaDeg', value: 3.06 }, ['SET', { ...NONE, gpaDeg: 3.06 }]],
  [C, ['DEFAULTS', NONE], 'set', { field: 'gpaDeg', value: 3.004 }, ['SET', { ...NONE, gpaDeg: 3 }]],
  [C, ['DEFAULTS', NONE], 'set', { field: 'tdzeFt', value: 238.4 }, ['SET', { ...NONE, tdzeFt: 238 }]],
  [C, ['DEFAULTS', NONE], 'set', { field: 'tdzeFt', value: -1500 }, ['SET', { ...NONE, tdzeFt: -1500 }]],
  [C, ['DEFAULTS', NONE], 'set', { field: 'tchFt', value: 0 }, ['SET', { ...NONE, tchFt: 0 }]],
  [C, ['SET', { ...NONE, dhFt: 300 }], 'set', { field: 'dhFt', value: 200 }, ['SET', { ...NONE, dhFt: 200 }]],
  [C, ['DEFAULTS', NONE], 'set', { field: 'gpaDeg', value: 3.51 }, 'BAD_ARGS'],
  [C, ['DEFAULTS', NONE], 'set', { field: 'gpaDeg', value: 2.49 }, 'BAD_ARGS'],
  [C, ['DEFAULTS', NONE], 'set', { field: 'dhFt', value: 99 }, 'BAD_ARGS'],
  [C, ['DEFAULTS', NONE], 'set', { field: 'tchFt', value: 201 }, 'BAD_ARGS'],
  [C, ['DEFAULTS', NONE], 'set', { field: 'tdzeFt', value: 15001 }, 'BAD_ARGS'],
  [C, ['DEFAULTS', NONE], 'set', { field: 'tdzeFt', value: null }, 'BAD_ARGS'],
  [C, ['DEFAULTS', NONE], 'set', { field: 'tdzeFt', value: '238' }, 'BAD_ARGS'],
  [C, ['DEFAULTS', NONE], 'set', { field: 'daFt', value: 400 }, 'BAD_ARGS'],
  [C, ['DEFAULTS', NONE], 'set', { field: 'tchFt' }, 'BAD_ARGS'],
  [C, ['SET', { ...NONE, gpaDeg: 3.06, dhFt: 300 }], 'reset', { field: 'gpaDeg' }, ['SET', { ...NONE, dhFt: 300 }]],
  [C, ['SET', { ...NONE, gpaDeg: 3.06 }], 'reset', { field: 'gpaDeg' }, ['DEFAULTS', NONE]],
  [C, ['DEFAULTS', NONE], 'reset', { field: 'gpaDeg' }, 'BAD_TRANSITION'],
  [C, ['SET', { ...NONE, gpaDeg: 3.06 }], 'reset', { field: 'tchFt' }, 'BAD_TRANSITION'],
  [C, ['SET', { ...NONE, gpaDeg: 3.06 }], 'reset', { field: 'gpaDeg', value: 3 }, 'BAD_ARGS'],
]));

test('parApproach: initial, registered, lives on a runway end, persist check', () => {
  assert.equal(PLACE_FACTS.parApproach, parApproach);
  assert.deepEqual(parApproach.initial(), { state: 'DEFAULTS', values: NONE });
  const end = newPlace({ id: 'LTAG/05', placeKind: 'runwayEnd', facts: ['releaseSwitch', 'parApproach'] });
  assert.deepEqual(end.facts.parApproach, { state: 'DEFAULTS', values: NONE, version: 0 });
  assert.throws(() => newPlace({ id: 'LTAG/05-23', placeKind: 'runway', values: { ends: ['LTAG/05', 'LTAG/23'] }, facts: ['parApproach'] }), /parApproach.*runway/);
  assert.equal(parApproach.persist.check({ state: 'SET', values: { ...NONE, gpaDeg: 3.06 } }), null);
  assert.notEqual(parApproach.persist.check({ state: 'DEFAULTS', values: { ...NONE, gpaDeg: 3.06 } }), null, 'state against values');
  assert.notEqual(parApproach.persist.check({ state: 'SET', values: { ...NONE, gpaDeg: 3.061 } }), null, 'off its step');
  assert.notEqual(parApproach.persist.check({ state: 'SET', values: { ...NONE, gpaDeg: 4 } }), null, 'out of the limits');
  assert.notEqual(parApproach.persist.check({ state: 'DEFAULTS', values: { tdzeFt: null } }), null, 'a value missing');
});

const place = (id = 'LTAG/05') => newPlace({ id, placeKind: 'runwayEnd', facts: ['releaseSwitch', 'parApproach'] });
const q = (hat, lookups = fixtureLookups(), subject = place()) => ({ hat, input: { fact: 'parApproach', kind: 'set' }, args: {},
  subject, relation: null, world: emptyWorld(), lookups });
const RULE = parApproach.writers.set;

test('fieldRole: the PAR of the end\'s field writes; nobody else (Q16, ADR 0190)', () => {
  assert.deepEqual(RULE, { by: 'fieldRole', role: ROLES.PAR });
  assert.deepEqual(parApproach.writers.reset, RULE);
  assert.equal(evaluateRule(RULE, q('PAR')), null, 'the PAR of LTAG');
  assert.deepEqual(evaluateRule(RULE, q('LC')), { refusal: 'NOT_WRITER', by: 'PAR' }, 'LC may not');
  assert.deepEqual(evaluateRule(RULE, q('AP')), { refusal: 'NOT_WRITER', by: 'PAR' }, 'AP as itself may not; holding PAR\'s hat it acts as PAR');
  // a PAR of another field (another Facility's Position that works LTAN only) may not
  const roles = { ...INCIRLIK_ROLES, PAR2: ROLES.PAR };
  const two = fixtureLookups({ roles, fieldsOf: (p) => (p === 'PAR2' ? ['LTAN'] : (Object.hasOwn(roles, p) ? ['LTAG'] : [])) });
  assert.deepEqual(evaluateRule(RULE, q('PAR2', two)), { refusal: 'NOT_WRITER', by: 'PAR' });
  // no PAR works the field: nobody may, said so
  const none = fixtureLookups({ fieldsOf: (p) => (p === 'PAR' ? ['LTAN'] : ['LTAG']) });
  assert.deepEqual(evaluateRule(RULE, q('PAR', none)), { refusal: 'NOT_WRITER', detail: 'LTAG: no PAR works the field' });
  // not a place
  assert.equal(evaluateRule(RULE, q('PAR', fixtureLookups(), { kind: 'flight', id: 'f1', facts: {} })).refusal, 'NOT_WRITER');
  assert.equal(reasonText({ refusal: 'NOT_WRITER', by: 'PAR' }, RULE), 'PAR works the field');
});

test('the words: TDZE, TCH, DH, GPA with a number; X and the word gives the file\'s back (on a place only)', () => {
  const world = emptyWorld();
  world.places['LTAG/05'] = place();
  const ctx = fixtureCtx({ world, subjectId: 'LTAG/05', hat: 'PAR' });
  const parse = (text) => parseEntry(text, ctx);
  assert.deepEqual(parse('GPA 3.06'), { fact: 'parApproach', kind: 'set', args: { field: 'gpaDeg', value: 3.06 } });
  assert.deepEqual(parse('gpa 3'), { fact: 'parApproach', kind: 'set', args: { field: 'gpaDeg', value: 3 } });
  assert.deepEqual(parse('TDZE 238'), { fact: 'parApproach', kind: 'set', args: { field: 'tdzeFt', value: 238 } });
  assert.deepEqual(parse('TDZE -12'), { fact: 'parApproach', kind: 'set', args: { field: 'tdzeFt', value: -12 } });
  assert.deepEqual(parse('TCH 50'), { fact: 'parApproach', kind: 'set', args: { field: 'tchFt', value: 50 } });
  assert.deepEqual(parse('DH 200'), { fact: 'parApproach', kind: 'set', args: { field: 'dhFt', value: 200 } });
  for (const [w, field] of [['TDZE', 'tdzeFt'], ['TCH', 'tchFt'], ['DH', 'dhFt'], ['GPA', 'gpaDeg']]) {
    assert.deepEqual(parse(`X ${w}`), { fact: 'parApproach', kind: 'reset', args: { field } });
  }
  assert.equal(parse('GPA').refusal, 'BAD_ARGS');
  assert.equal(parse('GPA 3.061').refusal, 'BAD_ARGS');
  assert.equal(parse('TCH 50 60').refusal, 'BAD_ARGS');
  assert.equal(parse('X GPA 3').refusal, 'BAD_ARGS');
  // on a flight the words are nobody's
  const flight = fixtureCtx({ subjectId: 'f1', hat: 'PAR' });
  assert.equal(parseEntry('GPA 3.06', flight).refusal, 'UNKNOWN_TOKEN');
});
