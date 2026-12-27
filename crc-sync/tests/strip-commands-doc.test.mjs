// docs/strip-commands.md is what a controller types from: every command in its tables goes through the real grammar, and
// every word the grammar knows is in it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { engineWorld, engineCtx } from './helpers/flight-engine-world.mjs';
import { doc, firstCells, ruleCells, placeOf, spoken } from './helpers/strip-commands.mjs';
import { fixtureCtx, fixtureLookups, INCIRLIK_ROLES } from './helpers/flight-lookups.mjs';

const require = createRequire(import.meta.url);
const { parseEntry, GRAMMARS } = require('../src/flight/grammar/index.js');
const { ROLES } = require('../src/facility/roles.js');
const { NIMITZ } = require('../src/flight/ship/deck/plans/index.js');
const { headed } = require('../src/flight/grammar/words.js');
const { foldLine } = require('../src/flight/line/fold.js');
const { emptyWorld } = require('../src/flight/engine/world.js');

test('every command of the list is one the grammar takes', () => {
  // No other flight, relation, request or airspace is in this world: a command that looks one up gets as far as that.
  const lookedUp = /^(405 )?(X )?(UN|SB|VS|FLW|MARSA|FORM|ENT|LINK|TKR|HAWK)\b/;
  const ctx = fixtureCtx({ now: Date.UTC(2020, 5, 1, 13, 50), subjectId: 'F1', hat: 'LC', lookups: { ...fixtureLookups({ fixes: ['ERGEP'], roles: { ...INCIRLIK_ROLES, LTAA15L: ROLES.CTR } }), deckPlanOf: () => ({ plan: NIMITZ }) } });
  const world = emptyWorld();
  for (const [id, placeKind] of [['LTAG/05', 'runwayEnd'], ['CVN72', 'ship'], ['CVN72/CAT3', 'catapult']]) world.places[id] = { kind: 'place', id, placeKind, facts: {} };
  world.shipAircraft = { sa1: { kind: 'shipAircraft', id: 'sa1', ship: 'CVN72', side: '405', facts: {} } };
  const on = (cell) => (placeOf(cell) ? { ...ctx, world, subjectId: placeOf(cell) } : ctx);
  const answers = [...firstCells, ...ruleCells].map(c => [c, parseEntry(spoken(c), on(c)).refusal]);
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
