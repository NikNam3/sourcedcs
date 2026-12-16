// docs/strip-commands.md is what a controller types from: every command in its tables goes through the real grammar, and
// every word the grammar knows is in it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { engineWorld, engineCtx } from './helpers/flight-engine-world.mjs';
import { fixtureCtx, fixtureLookups, INCIRLIK_ROLES } from './helpers/flight-lookups.mjs';

const require = createRequire(import.meta.url);
const { parseEntry, GRAMMARS } = require('../src/flight/grammar/index.js');
const { ROLES } = require('../src/efsp/authority/roles.js');
const { headed } = require('../src/flight/grammar/words.js');
const { foldLine } = require('../src/flight/line/fold.js');
const { emptyWorld } = require('../src/flight/engine/world.js');
const doc = fs.readFileSync(new URL('../../docs/strip-commands.md', import.meta.url), 'utf8');
const sections = doc.split(/^## /m).slice(1).filter(s => !/^(The five rules|Keys|Which strip|Several actions)/.test(s));
const firstCells = sections.flatMap(s => s.split('\n').filter(l => l.startsWith('| `')).map(l => /^\| `([^`]+)`/.exec(l)[1]));
// a runway in front is the place, which the client takes off (command-line-model.js placeLine)
const ON_RUNWAY = /^05 /;
const spoken = (cell) => cell.replace(ON_RUNWAY, '');
const rules = /^## The five rules$([\s\S]*?)^Altitudes/m.exec(doc)[1];
const ruleCells = [...rules.matchAll(/`([^`]+)`/g)].map(m => m[1]).filter(c => !/^(@|X|E|R|05)$/.test(c));

test('every command of the list is one the grammar takes', () => {
  // No other flight, relation, request or airspace is in this world: a command that looks one up gets as far as that.
  const lookedUp = /^(X )?(UN|SB|VS|FLW|MARSA|FORM|ENT)\b/;
  const ctx = fixtureCtx({ subjectId: 'F1', hat: 'LC', lookups: fixtureLookups({ fixes: ['ERGEP'], roles: { ...INCIRLIK_ROLES, CTR: ROLES.CTR } }) });
  const world = emptyWorld();
  world.places['LTAG/05'] = { kind: 'place', id: 'LTAG/05', placeKind: 'runwayEnd', facts: {} };
  const onRunway = { ...ctx, world, subjectId: 'LTAG/05' };
  const answers = [...firstCells, ...ruleCells].map(c => [c, parseEntry(spoken(c), ON_RUNWAY.test(c) ? onRunway : ctx).refusal]);
  assert.deepStrictEqual(answers.filter(([e, refusal]) => refusal !== undefined
    && !(lookedUp.test(e) && ['UNKNOWN_SUBJECT', 'UNKNOWN_AIRSPACE', 'BAD_TRANSITION', 'REQUEST_CLOSED'].includes(refusal))), []);
});

test('every line of several actions is taken whole, and the two refused are (H290)', () => {
  const section = /^## Several actions on one line$([\s\S]*?)^## /m.exec(doc)[1];
  const lines = [...section.matchAll(/^\| `([^`]+)`/gm)].map(m => m[1]);
  const both = [...section.matchAll(/\(`([^`]+)`\)/g)].map(m => m[1]).filter(t => t.includes(' ') && !t.startsWith('05'));
  const strips = [['AP', { surface: ['AIRBORNE'] }], ['LC', { surface: ['AIRBORNE'] }], ['CD', {}], ['GC', {}]]
    .map(([hat, facts]) => [hat, engineWorld({ f1: { control: ['HELD', { holder: hat }], ...facts } })]);
  const answers = (text) => strips.map(([hat, world]) => foldLine(world, { hat, sessionHats: [hat], subjectId: 'f1', text, basedOn: null, anyHat: true }, engineCtx()));
  assert.equal(lines.length + both.length, 8);
  for (const text of [...lines, ...both]) assert.ok(answers(text).some(a => !a.refusal && a.steps.length > 1), `${text}: ${JSON.stringify(answers(text).map(a => a.refusal))}`);
  for (const text of ['S210 S250', 'ILS 05 L090']) {
    assert.ok(section.includes(`\`${text}\``), text);
    assert.equal(answers(text)[0].refusal.refusal, 'REPLACES_EARLIER', text);
  }
});

test('every word of the grammar is in the list', () => {
  const words = [...doc.matchAll(/`([^`]+)`/g)].map(m => headed(spoken(m[1]).split(' '))[0]);
  const missing = GRAMMARS.flatMap(g => g.tokens).filter(t => !words.some(w => new RegExp(t).test(w)));
  assert.deepStrictEqual(missing, []);
});
