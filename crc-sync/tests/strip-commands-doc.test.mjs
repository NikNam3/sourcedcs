// docs/strip-commands.md is what a controller types from: every command in its tables goes through the real grammar, and
// every word the grammar knows is in it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fixtureCtx, fixtureLookups, INCIRLIK_ROLES } from './helpers/flight-lookups.mjs';

const require = createRequire(import.meta.url);
const { parseEntry, GRAMMARS } = require('../src/flight/grammar/index.js');
const { ROLES } = require('../src/efsp/authority/roles.js');
const doc = fs.readFileSync(new URL('../../docs/strip-commands.md', import.meta.url), 'utf8');
const sections = doc.split(/^## /m).slice(1).filter(s => !/^(Keys|Which strip)/.test(s));
const firstCells = sections.flatMap(s => s.split('\n').filter(l => l.startsWith('| `')).map(l => /^\| `([^`]+)`/.exec(l)[1]));
// a runway in front is the place, which the client takes off (command-line-model.js placeLine)
const entries = firstCells.map(c => c.replace(/^05 /, ''));

test('every command of the list is one the grammar takes', () => {
  // No other flight, relation, request or airspace is in this world: a command that looks one up gets as far as that.
  const lookedUp = /^(UN|SB|MT|XVS|XFLW|SPLIT|VS|FLW|MARSA|FORM|IN|PART|XPART)\b/;
  const ctx = fixtureCtx({ subjectId: 'F1', hat: 'LC', lookups: fixtureLookups({ roles: { ...INCIRLIK_ROLES, CTR: ROLES.CTR } }) });
  const answers = entries.map(e => [e, parseEntry(e, ctx).refusal]);
  assert.deepStrictEqual(answers.filter(([e, refusal]) => refusal !== undefined
    && !(lookedUp.test(e) && ['UNKNOWN_SUBJECT', 'REQUEST_CLOSED'].includes(refusal))), []);
});

test('every word of the grammar is in the list', () => {
  const words = [...doc.matchAll(/`([^`]+)`/g)].map(m => m[1].replace(/^05 /, '').split(' ')[0]);
  const missing = GRAMMARS.flatMap(g => g.tokens).filter(t => !words.some(w => new RegExp(t).test(w)));
  assert.deepStrictEqual(missing, []);
});
