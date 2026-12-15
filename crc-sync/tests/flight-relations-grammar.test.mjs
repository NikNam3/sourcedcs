// The relation grammar (STATE-MODEL-PLAN-S1 Task 10; questions.md Q23, Q24): PO, MARSA, MT, FORM, SPLIT, VS, FLW, PART.
// Callsigns resolve over ACTIVE flights (exact, upper case), areas over airspace places; none is UNKNOWN_SUBJECT,
// several is CHOOSE. Every row carries its cite.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { deepFreeze } from './helpers/flight-kit.mjs';
import { relationCtx, relationWorld } from './helpers/flight-relation-world.mjs';
import { fixtureLookups } from './helpers/flight-lookups.mjs';

const require = createRequire(import.meta.url);
const grammar = require('../src/flight/grammar/relations.js');
const { headed } = require('../src/flight/grammar/words.js');
const { isRefusal } = require('../src/flight/refusal.js');

const withRelations = (relations) => ({ world: { ...relationWorld(), relations } });
const marsaWith = (id, other, state = 'RECORDED') => ({ id, kind: 'marsa', state, version: 0, values: {},
  parties: [{ role: 'participant', flightId: 'f1', order: 1 }, { role: 'participant', flightId: other, order: 2 }] });
const pair = (kind, id, state, roles, other) => ({ id, kind, state, version: 0, values: kind === 'visualSep' ? { by: 'pilot' } : {},
  parties: [{ role: roles[0], flightId: 'f1' }, { role: roles[1], flightId: other }] });
const vs = (id, other) => pair('visualSep', id, 'APPLIED', ['flight', 'traffic'], other);
const flw = (id, other) => pair('follow', id, 'ISSUED', ['follower', 'traffic'], other);
const form = { id: 'x5', kind: 'formation', state: 'JOINED', version: 0,
  values: { type: 'STANDARD', breakupFix: null, members: [
    { flightId: 'f2', callsign: 'COBRA21', aircraft: {}, beacon: null, bindings: {} },
    { flightId: 'f3', callsign: 'HAWK31', aircraft: {}, beacon: null, bindings: {} }] },
  parties: [{ role: 'lead', flightId: 'f1' }, { role: 'member', flightId: 'f2', order: 1 }, { role: 'member', flightId: 'f3', order: 2 }] };

// [cite, words, want, ctx?]; want: the parsed entry or a refusal code / subset.
const ROWS = [
  ['P/CG RADAR POINT OUT; 5-4-7', 'PO AP', { relation: 'pointOut', kind: 'propose', args: { to: 'AP' } }],
  ['5-4-7', 'po ap', { relation: 'pointOut', kind: 'propose', args: { to: 'AP' } }],
  ['5-4-7', 'PO XYZ', 'UNKNOWN_POSITION'],
  ['5-4-7', 'PO', 'BAD_ARGS'],
  ['5-4-7', 'PO AP LC', 'BAD_ARGS'],
  ['2-1-11; H206', 'MARSA COBRA21', { relation: 'marsa', kind: 'record', args: { flights: ['f2'] } }],
  ['2-1-11; H206', 'MARSA COBRA21 HAWK31', { relation: 'marsa', kind: 'record', args: { flights: ['f2', 'f3'] } }],
  ['2-1-11; Q24', 'MARSA NOBODY1', { refusal: 'UNKNOWN_SUBJECT', detail: 'NOBODY1' }],
  ['2-1-11; Q24', 'MARSA DEAD41', 'UNKNOWN_SUBJECT'],
  ['2-1-11; Q24', 'MARSA TWIN51', { refusal: 'CHOOSE', candidates: ['f5', 'f6'] }],
  ['2-1-11', 'MARSA', 'BAD_ARGS'],
  ['9-2-13; local', 'X MARSA', { relation: 'marsa', relationId: 'x3', kind: 'terminate', args: {} }, withRelations({ x3: marsaWith('x3', 'f2') })],
  ['9-2-13; local; R1 M2 (a CHOOSE answerable by typing: the other flight\'s callsign)', 'X MARSA', { refusal: 'CHOOSE', candidates: ['COBRA21', 'HAWK31'] },
    withRelations({ x4: marsaWith('x4', 'f3'), x3: marsaWith('x3', 'f2') })],
  ['9-2-13; local', 'X MARSA HAWK31', { relation: 'marsa', relationId: 'x4', kind: 'terminate', args: {} },
    withRelations({ x3: marsaWith('x3', 'f2'), x4: marsaWith('x4', 'f3') })],
  ['9-2-13; local', 'X MARSA', 'UNKNOWN_SUBJECT', withRelations({ x3: marsaWith('x3', 'f2', 'TERMINATED') })],
  ['2-1-13; H207', 'FORM COBRA21', { relation: 'formation', kind: 'join', args: { members: ['f2'], type: 'STANDARD' } }],
  ['9-2-21 e; H207', 'FORM COBRA21 HAWK31 NS KEMER',
    { relation: 'formation', kind: 'join', args: { members: ['f2', 'f3'], type: 'NONSTANDARD', breakupFix: 'KEMER' } }],
  ['9-2-21 e', 'FORM COBRA21 NS', 'BAD_ARGS'],
  ['9-2-21 e', 'FORM COBRA21 NS NOWHERE', 'UNKNOWN_FIX'],
  ['9-2-21 e', 'FORM COBRA21 NS KEMER TARSU', 'BAD_ARGS'],
  ['2-1-13', 'FORM', 'BAD_ARGS'],
  ['2-1-13; H207; Q24', 'X FORM HAWK31', { relation: 'formation', relationId: 'x5', kind: 'split', args: { members: ['f3'] } },
    withRelations({ x5: form })],
  ['2-1-13; H207; Q24', 'X FORM cobra21 HAWK31', { relation: 'formation', relationId: 'x5', kind: 'split', args: { members: ['f2', 'f3'] } },
    withRelations({ x5: form })],
  ['2-1-13; Q24', 'X FORM VIPER11', { refusal: 'UNKNOWN_SUBJECT', detail: 'VIPER11' }, withRelations({ x5: form })],
  ['2-1-13; Q24', 'X FORM COBRA21', 'UNKNOWN_SUBJECT'],
  ['2-1-13; Q24; DES §2 (no first match: two members of one callsign)', 'X FORM COBRA21', { refusal: 'CHOOSE', candidates: ['f2', 'f3'] },
    withRelations({ x5: { ...form, values: { ...form.values, members: form.values.members.map(m => ({ ...m, callsign: 'COBRA21' })) } } })],
  ['2-1-13', 'X FORM', 'BAD_ARGS', withRelations({ x5: form })],
  ['7-2-1 a; local', 'VS COBRA21 T', { relation: 'visualSep', kind: 'apply', args: { traffic: 'f2', by: 'tower' } }],
  ['7-2-1 b; local', 'VS COBRA21 P', { relation: 'visualSep', kind: 'apply', args: { traffic: 'f2', by: 'pilot' } }],
  ['7-2-1; local', 'VS COBRA21', 'BAD_ARGS'],
  ['7-2-1; local', 'VS COBRA21 X', 'BAD_ARGS'],
  ['3-8-1; 7-4-3 b 2; local; Q13', 'FLW HAWK31', { relation: 'follow', kind: 'issue', args: { traffic: 'f3', field: 'LTAG' } }],
  ['3-8-1; Q13', 'FLW HAWK31', { refusal: 'CHOOSE', candidates: ['@LTAG', '@LTAN'] },
    { lookups: fixtureLookups({ fieldsOf: () => ['LTAG', 'LTAN'] }) }],
  // no field: none sent, the writer rules decide (ruling M10; a Center holding control may issue it)
  ['3-8-1; 7-4-3 b 2; M10', 'FLW HAWK31', { relation: 'follow', kind: 'issue', args: { traffic: 'f3' } },
    { lookups: fixtureLookups({ fieldsOf: () => [] }) }],
  ['3-8-1; M10', 'FLW HAWK31', { relation: 'follow', kind: 'issue', args: { traffic: 'f3' } }, { hat: null }],
  ['3-8-1; local', 'FLW', 'BAD_ARGS'],
  ['3-8-1; local', 'FLW HAWK31 COBRA21', 'BAD_ARGS'],
  // the end words (S2 Q8); a CHOOSE names the other flight's callsign, which the word takes (R1 M2)
  ['7-2-1; local; R1 M2', 'X VS', { refusal: 'CHOOSE', candidates: ['COBRA21', 'HAWK31'] }, withRelations({ x3: vs('x3', 'f2'), x4: vs('x4', 'f3') })],
  ['7-2-1; local', 'X VS HAWK31', { relation: 'visualSep', relationId: 'x4', kind: 'end', args: {} },
    withRelations({ x3: vs('x3', 'f2'), x4: vs('x4', 'f3') })],
  ['3-8-1; local; R1 M2', 'X FLW', { refusal: 'CHOOSE', candidates: ['COBRA21', 'HAWK31'] }, withRelations({ x3: flw('x3', 'f2'), x4: flw('x4', 'f3') })],
  ['3-8-1; local; R1 M2 (XFLW [@<FIELD>] [<TRAFFIC>])', 'X FLW HAWK31', { relation: 'follow', relationId: 'x4', kind: 'end', args: { field: 'LTAG' } },
    withRelations({ x3: flw('x3', 'f2'), x4: flw('x4', 'f3') })],
  ['3-8-1; local; R1 M2', 'X FLW @LTAG cobra21', { relation: 'follow', relationId: 'x3', kind: 'end', args: { field: 'LTAG' } },
    withRelations({ x3: flw('x3', 'f2'), x4: flw('x4', 'f3') })],
  ['3-8-1; local', 'X FLW', { relation: 'follow', relationId: 'x3', kind: 'end', args: { field: 'LTAG' } }, withRelations({ x3: flw('x3', 'f2') })],
  ['3-8-1; local', 'X FLW COBRA21', { refusal: 'UNKNOWN_SUBJECT', detail: 'follows nothing' }, withRelations({ x4: flw('x4', 'f3') })],
  ['3-8-1; local', 'X FLW COBRA21 HAWK31', 'BAD_ARGS', withRelations({ x3: flw('x3', 'f2') })],
  ['9-3-1; H208; local', 'PART R-7201', { relation: 'airspaceParticipation', kind: 'request', args: { area: 'R-7201', as: 'PARTICIPANT' } }],
  ['9-3-4; H208; local', 'PART r-7201 T', { relation: 'airspaceParticipation', kind: 'request', args: { area: 'R-7201', as: 'TRANSIT' } }],
  ['9-3-1 a; H208; local', 'PART R-7201 T PR',
    { relation: 'airspaceParticipation', kind: 'request', args: { area: 'R-7201', as: 'TRANSIT', by: 'PILOT_REPORTED' } }],
  ['9-3-1 b; H208; local', 'PART R-7201 UA',
    { relation: 'airspaceParticipation', kind: 'request', args: { area: 'R-7201', as: 'PARTICIPANT', by: 'USING_AGENCY' } }],
  ['14 CFR 73.17; local', 'PART W-1 JU T',
    { relation: 'airspaceParticipation', kind: 'request', args: { area: 'W-1', as: 'TRANSIT', by: 'JOINT_USE' } }],
  ['9-3-1; local', 'PART R-7201 PR UA', 'BAD_ARGS'],
  ['9-3-1; local', 'PART R-7201 T T', 'BAD_ARGS'],
  ['9-3-1; local', 'PART R-0000', { refusal: 'UNKNOWN_SUBJECT', detail: 'R-0000' }],
  ['9-3-1; DES §2 (no first match: two areas whose ids differ only in case)', 'PART R-7201', { refusal: 'CHOOSE', candidates: ['R-7201', 'r-7201'] },
    { world: (() => { const w = relationWorld(); return { ...w, places: { ...w.places, 'r-7201': { ...w.places['R-7201'], id: 'r-7201' } } }; })() }],
  ['9-3-1; local', 'PART', 'BAD_ARGS'],
];

test('the relation grammar: each token, each refusal', (t) => {
  const failures = [];
  ROWS.forEach(([cite, line, want, over = {}], i) => {
    if (typeof cite !== 'string' || !cite.trim()) throw new Error(`row ${i}: no cite`);
    try {
      const words = headed(line.split(' ').map(w => w.toUpperCase()));
      assert.ok(grammar.tokens.some(src => new RegExp(src, 'i').test(words[0])), `no token matches ${words[0]}`);
      const got = grammar.parse(deepFreeze(words), deepFreeze(relationCtx(over)));
      if (typeof want === 'string') assert.ok(isRefusal(got) && got.refusal === want, `expected ${want}, got ${JSON.stringify(got)}`);
      else if (want.refusal) for (const [k, v] of Object.entries(want)) assert.deepStrictEqual(got[k], v, `refusal ${JSON.stringify(got)}`);
      else assert.deepStrictEqual(got, want);
    } catch (e) {
      failures.push(`row ${i} "${line}" (${cite}): ${e.message}`);
    }
  });
  if (failures.length) assert.fail(failures.join('\n'));
  t.diagnostic(`${ROWS.length} rows`);
});

test('tokens are anchored and distinct', () => {
  assert.deepEqual(grammar.tokens, ['^PO$', '^MARSA$', '^X MARSA$', '^FORM$', '^X FORM$', '^VS$', '^X VS$', '^FLW$', '^X FLW$',
    '^PART$', '^X PART$']);
  // a relation grammar has no `fact`; it names the relation kinds it answers (mid review finding 13)
  assert.equal(Object.hasOwn(grammar, 'fact'), false);
  assert.deepEqual([...grammar.relations].sort(), Object.keys(require('../src/flight/relations/index.js').RELATIONS).sort());
});
