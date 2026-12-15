// The grammar router (STATE-MODEL-PLAN-S1 Task 15; docs/wip/DES-STATE-MODEL.md §5.4, §5.7; questions.md Q31; ruling
// M9): typed text is upper-cased, trimmed and split on white space, its first word routed to the one grammar module
// whose anchored tokens claim it (none: UNKNOWN_TOKEN; several: AMBIGUOUS_TOKEN with the candidates, never the first
// match), and `UN` / `SB` answer the oldest open request addressed to the hat. The uniqueness table holds example
// words for every token pattern of every module; a pattern with no row, or a row whose pattern is gone, fails it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fixtureCtx } from './helpers/flight-lookups.mjs';
import { deepFreeze } from './helpers/flight-kit.mjs';

const require = createRequire(import.meta.url);
const { parseEntry, tokensFor, claimsOf, GRAMMARS, routerOf } = require('../src/flight/grammar/index.js');
const { APPROACH_TYPES } = require('../src/flight/facts/lateral-args.js');
const { emptyWorld } = require('../src/flight/engine/world.js');

const ctxOf = (over = {}) => deepFreeze({ ...fixtureCtx({ subjectId: 'F1', hat: 'LC' }), ...over });

test('normalises case and space: "  fc  lc " is a frequency send to LC (Review Focus 3, M9)', () => {
  assert.deepStrictEqual(parseEntry('  fc  lc ', ctxOf()),
    { fact: 'frequency', kind: 'send', args: { position: 'LC', mode: 'CONTACT' } });
  assert.deepStrictEqual(parseEntry('Fc\tLc', ctxOf()), parseEntry('FC LC', ctxOf()));
});

test('unknown position: FC XYZ is UNKNOWN_POSITION, never a guessed one (Review Focus 3)', () => {
  const got = parseEntry('FC XYZ', ctxOf());
  assert.equal(got.refusal, 'UNKNOWN_POSITION');
  assert.equal(got.detail, 'XYZ');
  assert.equal(parseEntry('ho  xyz', ctxOf()).refusal, 'UNKNOWN_POSITION');
});

test('a word no module claims is UNKNOWN_TOKEN naming it; nothing typed is BAD_ARGS', () => {
  assert.deepStrictEqual(parseEntry('zzz 1', ctxOf()), { refusal: 'UNKNOWN_TOKEN', detail: 'ZZZ' });
  assert.equal(parseEntry('   ', ctxOf()).refusal, 'BAD_ARGS');
  assert.equal(parseEntry('', ctxOf()).refusal, 'BAD_ARGS');
});

test('a relation entry comes back as the relations module answers it (carry.md Task 15)', () => {
  assert.deepStrictEqual(parseEntry('po ap', ctxOf()), { relation: 'pointOut', kind: 'propose', args: { to: 'AP' } });
});

test('two modules claiming a word: AMBIGUOUS_TOKEN with both, never the first match (DES §2 anti-goals)', () => {
  const one = { fact: 'one', tokens: ['^X\\d$'], parse: () => ({ kind: 'a', args: {} }) };
  const two = { fact: 'two', tokens: ['^X1$'], parse: () => ({ kind: 'b', args: {} }) };
  const r = routerOf([one, two]);
  assert.deepStrictEqual(r.parseEntry('x1', ctxOf()), { refusal: 'AMBIGUOUS_TOKEN', detail: 'X1', candidates: ['one', 'two'] });
  assert.deepStrictEqual(r.parseEntry('x2', ctxOf()), { fact: 'one', kind: 'a', args: {} });
  assert.throws(() => routerOf([{ fact: 'bad', tokens: ['X1'], parse: () => null }]), /anchored/);
  assert.throws(() => routerOf([one, { ...one }]), /twice/);
});

test('tokensFor gives a fact\'s token sources (DES §5.7); a fact with no typed words has none', () => {
  assert.deepStrictEqual(tokensFor('frequency'), ['^FC$', '^MON$', '^CI$']);
  assert.deepStrictEqual(tokensFor('plan'), []);
  assert.throws(() => tokensFor('nope'), /unknown fact/);
});

// --- UN / SB (questions.md Q31; DES §5.4; 2-1-18) ---

function withRequests() {
  const world = emptyWorld();
  world.flights.F1 = { kind: 'flight', id: 'F1', callsign: 'TEST11', life: { state: 'ACTIVE' }, facts: {} };
  const req = (id, to, state = 'OPEN') => ({ id, subjectId: 'F1', fact: 'control', transition: { kind: 'accept', args: {} },
    from: 'GC', to, restrictions: null, state, basedOnVersion: 0 });
  world.requests = { r10: req('r10', 'LC'), r2: req('r2', 'LC', 'STANDING_BY'), r1: req('r1', 'LC', 'GRANTED'), r3: req('r3', 'AP') };
  return world;
}

test('UN refuses and SB stands by the oldest open request addressed to the hat, by opening order (Q31, 2-1-18)', () => {
  const ctx = ctxOf({ world: withRequests() });
  assert.deepStrictEqual(parseEntry(' un ', ctx), { answer: 'unable', requestId: 'r2' });
  assert.deepStrictEqual(parseEntry('sb', ctx), { answer: 'standBy', requestId: 'r2' });
  assert.deepStrictEqual(parseEntry('UN', ctxOf({ world: withRequests(), hat: 'AP' })), { answer: 'unable', requestId: 'r3' });
});

test('UN / SB with no open request to the hat is REQUEST_CLOSED; a word after them is BAD_ARGS (Q31)', () => {
  assert.equal(parseEntry('UN', ctxOf({ world: withRequests(), hat: 'GC' })).refusal, 'REQUEST_CLOSED');
  assert.equal(parseEntry('SB', ctxOf()).refusal, 'REQUEST_CLOSED');
  assert.equal(parseEntry('UN r2', ctxOf({ world: withRequests() })).refusal, 'BAD_ARGS');
});

// --- The uniqueness table: module name -> token source -> example first words (every alternative of a pattern) ---

const UNIQUENESS = {
  answer: { '^UN$': ['UN'], '^SB$': ['SB'] },
  clearance: { '^CAF$': ['CAF'], '^CLR$': ['CLR'], '^(A|F)$': ['A', 'F'], '^REL$': ['REL'], '^REL@\\d{4}$': ['REL@1230'],
    '^V\\d{4}$': ['V1230'], '^HOLD$': ['HOLD'] },
  control: { '^HO$': ['HO'], '^PU$': ['PU'] },
  emergency: { '^MINFUEL$': ['MINFUEL'], '^PAN$': ['PAN'], '^MAYDAY$': ['MAYDAY'], '^NORM$': ['NORM'] },
  frequency: { '^FC$': ['FC'], '^MON$': ['MON'], '^CI$': ['CI'] },
  lateral: { '^DCT$': ['DCT'], '^RTE$': ['RTE'], '^(TL|TR)\\d{3}$': ['TL090', 'TR270'], '^FH\\d{3}$': ['FH360'],
    '^RH$': ['RH'], '^RON$': ['RON'], '^H$': ['H'], '^IN$': ['IN'], [`^(${APPROACH_TYPES.join('|')})$`]: [...APPROACH_TYPES],
    '^CXA$': ['CXA'], '^MA$': ['MA'], '^CO$': ['CO'] },
  pattern: { '^PAT$': ['PAT'], '^#\\d{1,2}$': ['#1', '#9', '#12'], '^GA$': ['GA'], '^CL$': ['CL'], '^(RP|RX)$': ['RP', 'RX'] },
  radarId: { '^RC$': ['RC'], '^RTERM$': ['RTERM'] },
  relations: { '^PO$': ['PO'], '^MARSA$': ['MARSA'], '^MT$': ['MT'], '^FORM$': ['FORM'], '^SPLIT$': ['SPLIT'], '^VS$': ['VS'],
    '^FLW$': ['FLW'], '^PART$': ['PART'], '^XVS$': ['XVS'], '^XFLW$': ['XFLW'], '^XPART$': ['XPART'] },
  releaseSwitch: { '^RQD$': ['RQD'], '^AUTO$': ['AUTO'] },
  runwayStatus: { '^OPEN$': ['OPEN'], '^CLSD$': ['CLSD'], '^WORKS$': ['WORKS'], '^INSP$': ['INSP'] },
  rules: { '^IFR$': ['IFR'], '^SVFR$': ['SVFR'], '^CXL$': ['CXL'], '^INIT$': ['INIT'], '^VFR$': ['VFR'] },
  speed: { '^S\\d{3}[+-]?$': ['S250', 'S250+', 'S250-'], '^M\\d{2}[+-]?$': ['M82', 'M82+', 'M82-'], '^RNS$': ['RNS'] },
  surface: { '^TX$': ['TX'], '^HS$': ['HS'], '^LUAW$': ['LUAW'], '^CTO$': ['CTO'], '^CXT$': ['CXT'], '^AB$': ['AB'],
    '^(L|TG|SG|LA|OPT)$': ['L', 'TG', 'SG', 'LA', 'OPT'], '^CONT$': ['CONT'], '^LND$': ['LND'], '^PRK$': ['PRK'] },
  vertical: { '^\\d{3}$': ['120', '005'], '^B\\d{3}\\d{3}$': ['B080120'], '^\\d{3}B\\d{3}$': ['080B120'], '^CRZ\\d{3}$': ['CRZ120'],
    '^CVIA(\\d{3})?$': ['CVIA', 'CVIA120'], '^DVIA(\\d{3})?$': ['DVIA', 'DVIA050'], '^OTP(\\d{3})?$': ['OTP', 'OTP095'],
    '^VFRC\\d{3}$': ['VFRC065'], '^PD\\d{3}$': ['PD040'], '^CR$': ['CR'], '^EXP\\d{3}$': ['EXP150'] },
  vfrService: { '^FF$': ['FF'], '^CLC$': ['CLC'], '^CLB$': ['CLB'], '^RST$': ['RST'], '^ROS$': ['ROS'] },
};

test('uniqueness table: every token pattern of every module has examples, and each routes to exactly its own module', () => {
  const failures = [];
  const names = GRAMMARS.map(g => g.name);
  for (const n of Object.keys(UNIQUENESS)) if (!names.includes(n)) failures.push(`table names ${n}, no such module`);
  for (const g of GRAMMARS) {
    const rows = UNIQUENESS[g.name] ?? {};
    for (const src of g.tokens) if (!Object.hasOwn(rows, src)) failures.push(`${g.name} ${src}: no example row`);
    for (const [src, words] of Object.entries(rows)) {
      if (!g.tokens.includes(src)) { failures.push(`${g.name} ${src}: row for a pattern the module no longer has`); continue; }
      if (words.length === 0) failures.push(`${g.name} ${src}: no example word`);
      for (const w of words) {
        if (!new RegExp(src).test(w)) failures.push(`${g.name} ${src}: example ${w} does not match its own pattern`);
        const claims = claimsOf(w);
        if (claims.length !== 1 || claims[0] !== g.name) failures.push(`${w} (${g.name} ${src}) is claimed by [${claims.join(', ')}]`);
      }
    }
  }
  if (failures.length) assert.fail(failures.join('\n'));
});

test('every module the router holds is registered once: each fact grammar, the relations and the answers', () => {
  const names = GRAMMARS.map(g => g.name).sort();
  assert.deepStrictEqual(names, ['answer', 'clearance', 'control', 'emergency', 'frequency', 'lateral', 'pattern', 'radarId',
    'relations', 'releaseSwitch', 'rules', 'runwayStatus', 'speed', 'surface', 'vertical', 'vfrService']);
});
