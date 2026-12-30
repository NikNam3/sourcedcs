// The grammar router (STATE-MODEL-PLAN-S1 Task 15; docs/wip/DES-STATE-MODEL.md §5.4, §5.7; questions.md Q31; ruling
// M9): typed text is upper-cased, trimmed and split on white space, its first word routed to the one grammar module
// whose anchored tokens claim it (none: UNKNOWN_TOKEN; several: AMBIGUOUS_TOKEN with the candidates, never the first
// match), and `UN` / `SB` answer the oldest open request addressed to the hat. The uniqueness table holds example
// words for every token pattern of every module; a pattern with no row, or a row whose pattern is gone, fails it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fixtureCtx, fixtureLookups } from './helpers/flight-lookups.mjs';
import { deepFreeze } from './helpers/flight-kit.mjs';

const require = createRequire(import.meta.url);
const { parseEntry, tokensFor, claimsOf, typedName, GRAMMARS, routerOf, splitAttest, wordsOf, parseWords } = require('../src/flight/grammar/index.js');
const { isExtraWord } = require('../src/flight/grammar/words.js');
const { APPROACH_TYPES } = require('../src/flight/facts/lateral-args.js');
const { ROLES } = require('../src/facility/roles.js');
const LEGS = require('../src/flight/facts/pattern-legs.js');
const { emptyWorld } = require('../src/flight/engine/world.js');

const ctxOf = (over = {}) => deepFreeze({ ...fixtureCtx({ subjectId: 'F1', hat: 'LC' }), ...over });

test('normalises case and space: "  fc  lc " is a frequency send to LC (Review Focus 3, M9)', () => {
  assert.deepStrictEqual(parseEntry('  fc  lc ', ctxOf()),
    { fact: 'frequency', kind: 'send', args: { position: 'LC', mode: 'CONTACT' } });
  assert.deepStrictEqual(parseEntry('Fc\tLc', ctxOf()), parseEntry('LC', ctxOf()));
});

test('unknown position: FC XYZ is UNKNOWN_POSITION, never a guessed one (Review Focus 3)', () => {
  const got = parseEntry('FC XYZ', ctxOf());
  assert.equal(got.refusal, 'UNKNOWN_POSITION');
  assert.equal(got.detail, 'XYZ');
  assert.equal(parseEntry('ho  xyz', ctxOf()).refusal, 'UNKNOWN_POSITION');
});

test('a sector of the hat\'s own Center by its number; another Center\'s only whole (ADR 0198)', () => {
  const roles = { LTAA14L: ROLES.CTR, LTAA15L: ROLES.CTR, LCCC15L: ROLES.CTR, AP: ROLES.AP, LTBB15L: ROLES.CTR };
  const facilityOf = (id) => ({ LTAA14L: 'SOUTH', LTAA15L: 'SOUTH', LCCC15L: 'NORTH', AP: 'FIELD', LTBB15L: 'EAST' })[id] ?? null;
  const at = (hat, text) => parseEntry(text, fixtureCtx({ hat, lookups: fixtureLookups({ roles, facilityOf }) }));
  assert.equal(at('LTAA14L', 'HO 15L').args.to, 'LTAA15L');
  assert.equal(at('LTAA14L', 'HO LCCC15L').args.to, 'LCCC15L');
  assert.equal(at('LTAA14L', 'FC 15L').args.position, 'LTAA15L');
  assert.equal(at('LTAA14L', 'MON 15L').args.position, 'LTAA15L');
  assert.equal(at('LTAA14L', 'PO 15L').args.to, 'LTAA15L');
  assert.equal(at('LCCC15L', 'HO 14L').refusal, 'UNKNOWN_POSITION', 'no sector 14 in the north');
  for (const verb of ['HO', 'PO']) assert.deepEqual([at('AP', `${verb} 15L`).refusal, at('AP', `${verb} 15L`).detail], ['UNKNOWN_POSITION', '15L'], 'from outside a number names no Center');
  assert.notEqual(at('LTAA14L', '15L').fact, 'frequency', 'alone it is a runway');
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
  const one = { fact: 'one', tokens: ['^Z\\d$'], parse: () => ({ kind: 'a', args: {} }) };
  const two = { fact: 'two', tokens: ['^Z1$'], parse: () => ({ kind: 'b', args: {} }) };
  const r = routerOf([one, two]);
  assert.deepStrictEqual(r.parseEntry('z1', ctxOf()), { refusal: 'AMBIGUOUS_TOKEN', detail: 'Z1', candidates: ['one', 'two'] });
  assert.deepStrictEqual(r.parseEntry('z2', ctxOf()), { fact: 'one', kind: 'a', args: {} });
  assert.throws(() => routerOf([{ fact: 'bad', tokens: ['Z1'], parse: () => null }]), /anchored/);
  assert.throws(() => routerOf([one, { ...one }]), /twice/);
});

// H285, rule 1: a value alone is the instruction
test('a name alone is said with its verb: a Position is FC, a fix is DCT', () => {
  const same = (bare, whole, ctx = ctxOf()) => assert.deepStrictEqual(parseEntry(bare, ctx), parseEntry(whole, ctx), bare);
  same('AP', 'FC AP');
  same('ap @tarsu', 'FC AP @TARSU');
  same('ADV', 'FC ADV');
  same('KEMER', 'DCT KEMER');
  assert.equal(parseEntry('AP', ctxOf()).fact, 'frequency');
  assert.deepStrictEqual(parseEntry('KEMER', ctxOf()), { fact: 'lateral', kind: 'direct', args: { fix: 'KEMER' } });
  assert.equal(parseEntry('KEMER MANAZ', ctxOf()).refusal, 'BAD_ARGS');
});

test('a name that is a Position and a fix is asked for, one that is also a verb is the verb', () => {
  const ctx = ctxOf({ lookups: fixtureLookups({ fixes: ['AP', 'MARSA'] }) });
  assert.deepStrictEqual(parseEntry('AP', ctx), { refusal: 'CHOOSE', detail: 'AP', candidates: ['FC AP', 'DCT AP'] });
  assert.equal(parseEntry('MARSA', ctx).refusal, 'BAD_ARGS', 'the verb, which lacks its callsign');
  assert.deepStrictEqual(parseEntry('DCT MARSA', ctx).args, { fix: 'MARSA' });
  assert.deepStrictEqual(['KEMER', 'MARSA', 'AP'].map(w => typedName(w, 'lateral', ctx)), ['KEMER', 'DCT MARSA', 'DCT AP']);
  assert.deepStrictEqual(['LC', 'AP'].map(w => typedName(w, 'frequency', ctx)), ['LC', 'FC AP']);
});

// rule 4
test('X takes the word it cancels; alone, or before a word nothing cancels, it is refused', () => {
  assert.deepStrictEqual(parseEntry('x to', ctxOf()), { fact: 'surface', kind: 'cancelTakeoff', args: { field: 'LTAG' } });
  assert.equal(parseEntry('X', ctxOf()).refusal, 'BAD_ARGS');
  assert.deepStrictEqual(parseEntry('X KEMER', ctxOf()), { refusal: 'UNKNOWN_TOKEN', detail: 'X KEMER' });
});

test('a runway never clears anyone without its verb', () => {
  assert.equal(parseEntry('LTAG/05', ctxOf()).refusal, 'UNKNOWN_TOKEN');
  // A bare number is no runway either: the vertical grammar names the three digits an altitude takes.
  for (const w of ['05', '23']) assert.deepStrictEqual(parseEntry(w, ctxOf()), { refusal: 'BAD_ARGS', detail: `altitude in three digits: 0${w}` }, w);
});

test('a place takes the words of places, a flight those of flights: HFR is both', () => {
  const world = emptyWorld();
  world.places['LTAG/05'] = { kind: 'place', id: 'LTAG/05', placeKind: 'runwayEnd', facts: {} };
  const at = (text) => parseEntry(text, ctxOf({ world, subjectId: 'LTAG/05' }));
  assert.deepStrictEqual(at('HFR'), { fact: 'releaseSwitch', kind: 'set', args: { mode: 'REQUIRED' } });
  assert.deepStrictEqual(at('x hfr'), { fact: 'releaseSwitch', kind: 'set', args: { mode: 'AUTO' } });
  assert.equal(at('240').refusal, 'UNKNOWN_TOKEN');
  // the runway in use (ADR 0189): USE, ARR, DEP and X USE, with the approach in use after USE or ARR
  assert.deepStrictEqual(at('USE'), { fact: 'runwayUse', kind: 'set', args: { use: 'BOTH' } });
  assert.deepStrictEqual(at('use ils'), { fact: 'runwayUse', kind: 'set', args: { use: 'BOTH', approach: 'ILS' } });
  assert.deepStrictEqual(at('ARR TAC'), { fact: 'runwayUse', kind: 'set', args: { use: 'ARRIVALS', approach: 'TAC' } });
  assert.deepStrictEqual(at('DEP'), { fact: 'runwayUse', kind: 'set', args: { use: 'DEPARTURES' } });
  assert.deepStrictEqual(at('X USE'), { fact: 'runwayUse', kind: 'set', args: { use: 'NONE' } });
  assert.equal(at('ARR XYZ').refusal, 'BAD_ARGS');
  assert.equal(at('DEP ILS').refusal, 'BAD_ARGS');
  assert.equal(parseEntry('USE', ctxOf()).refusal, 'UNKNOWN_TOKEN');
  assert.deepStrictEqual(parseEntry('HFR 10M', ctxOf()), { fact: 'clearance', kind: 'holdRelease', args: { expectedDelay: 10 } });
  assert.equal(parseEntry('OPEN', ctxOf()).refusal, 'UNKNOWN_TOKEN');
});

test('tokensFor gives a fact\'s token sources (DES §5.7); a fact with no typed words has none', () => {
  assert.deepStrictEqual(tokensFor('frequency'), ['^FC$', '^MON$', '^CI$']);
  assert.deepStrictEqual(tokensFor('plan'), []);
  assert.throws(() => tokensFor('nope'), /unknown fact/);
});

test('the names a fact takes: the receivers of a hat as a pattern', () => {
  const tokens = tokensFor('frequency', ctxOf());
  const last = new RegExp(tokens.at(-1));
  for (const w of ['AP', 'GC', 'PAR', 'ADV']) assert.match(w, last);
  assert.doesNotMatch('KEMER', last);
});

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
  airspaceEntry: { '^ENT$': ['ENT'], '^X ENT$': ['X ENT'] },
  answer: { '^UN$': ['UN'], '^SB$': ['SB'] },
  clearance: { '^C$': ['C'], '^REL$': ['REL'], '^VOID$': ['VOID'], '^HFR$': ['HFR'] },
  control: { '^HO$': ['HO'], '^PU$': ['PU'] },
  emergency: { '^MINFUEL$': ['MINFUEL'], '^PAN$': ['PAN'], '^MAYDAY$': ['MAYDAY'], '^X (MINFUEL|PAN|MAYDAY)$': ['X MINFUEL', 'X PAN', 'X MAYDAY'] },
  frequency: { '^FC$': ['FC'], '^MON$': ['MON'], '^CI$': ['CI'] },
  lateral: { '^DCT$': ['DCT'], '^VIA$': ['VIA'], '^[LRH]\\d{3}$': ['L090', 'R270', 'H360'], '^(HI|LO)$': ['HI', 'LO'], '^RH$': ['RH'], '^RON$': ['RON'], '^H$': ['H'],
    [`^(${APPROACH_TYPES.join('|')})$`]: [...APPROACH_TYPES], [`^X (${APPROACH_TYPES.join('|')})$`]: APPROACH_TYPES.map(a => `X ${a}`),
    '^MA$': ['MA'], '^CO$': ['CO'] },
  pattern: { [`^(${LEGS.join('|')})$`]: [...LEGS], '^#\\d{1,2}$': ['#1', '#9', '#12'], '^GA$': ['GA'], '^CL$': ['CL'], '^R$': ['R'] },
  radarId: { '^RC$': ['RC'], '^X RC$': ['X RC'] },
  relations: { '^PO$': ['PO'], '^MARSA$': ['MARSA'], '^X MARSA$': ['X MARSA'], '^FORM$': ['FORM'], '^X FORM$': ['X FORM'], '^VS$': ['VS'],
    '^X VS$': ['X VS'], '^FLW$': ['FLW'], '^X FLW$': ['X FLW'], '^TKR$': ['TKR'], '^HAWK$': ['HAWK'], '^X TKR$': ['X TKR'] },
  tanker: { '^SOUR$': ['SOUR'] },
  releaseSwitch: { '^HFR$': ['HFR'], '^X HFR$': ['X HFR'] },
  airPlan: { '^WIN$': ['WIN'], '^CHG$': ['CHG'], '^CLOSE$': ['CLOSE'], '^X WIN$': ['X WIN'] },
  deckJets: { '^TOW$': ['TOW'], '^TOWSTOP$': ['TOWSTOP'], '^TURN$': ['TURN'], '^LOWER$': ['LOWER'], '^RAISE$': ['RAISE'], '^AWAY$': ['AWAY'], '^SPARE$': ['SPARE'], '^DOWN$': ['DOWN'], '^X (SPARE|DOWN)$': ['X SPARE', 'X DOWN'], '^RESPOT$': ['RESPOT'] },
  deckCrew: { '^DECK$': ['DECK'] },
  deckFirst: { '^FIRST$': ['FIRST'], '^X FIRST$': ['X FIRST'], '^FODWALK$': ['FODWALK'], '^X FODWALK$': ['X FODWALK'] },
  deckLights: { '^LIGHTS$': ['LIGHTS'] },
  landingArea: { '^PREP$': ['PREP'], '^RDY$': ['RDY'], '^FOUL$': ['FOUL'], '^MINWIND$': ['MINWIND'] },
  catapult: { '^LCH$': ['LCH'], '^SEC$': ['SEC'] },
  flyingCase: { '^CASE$': ['CASE'], '^LCASE$': ['LCASE'] },
  delta: { '^DELTA$': ['DELTA'] },
  shipNumbers: { '^MRAD$': ['MRAD'], '^X MRAD$': ['X MRAD'], '^DRAD$': ['DRAD'], '^X DRAD$': ['X DRAD'], '^DIV$': ['DIV'], '^X DIV$': ['X DIV'] },
  shipOrder: { '^HELM$': ['HELM'], '^X HELM$': ['X HELM'], '^FORM$': ['FORM'], '^STN$': ['STN'], '^GUARD$': ['GUARD'], '^X GUARD$': ['X GUARD'] },
  ownFormations: { '^SAVE$': ['SAVE'], '^X SAVE$': ['X SAVE'] },
  dueRegard: { '^DUE$': ['DUE'], '^X DUE$': ['X DUE'] },
  launch: { '^LIST$': ['LIST'], '^X LIST$': ['X LIST'], '^EVT$': ['EVT'], '^ORD$': ['ORD'], '^CAT$': ['CAT'], '^HOLD$': ['HOLD'], '^X HOLD$': ['X HOLD'], '^UP$': ['UP'], '^DOWN$': ['DOWN'], '^TAXI$': ['TAXI'], '^POPEYE$': ['POPEYE'], '^ONTOP$': ['ONTOP'], '^KILO$': ['KILO'] },
  recovery: { '^SWEET$': ['SWEET'], '^CKIN$': ['CKIN'], '^FUEL$': ['FUEL'], '^EAT$': ['EAT'], '^ESTB$': ['ESTB'], '^COMM$': ['COMM'], '^X COMM$': ['X COMM'], '^WO$': ['WO'], '^SPIN$': ['SPIN'], '^ZONE$': ['ZONE'], '^HOOKUP$': ['HOOKUP'], '^HOOKDN$': ['HOOKDN'], '^AGAIN$': ['AGAIN'], '^X AGAIN$': ['X AGAIN'] },
  shipAircraft: { '^LINK$': ['LINK'], '^X LINK$': ['X LINK'], '^SIDE$': ['SIDE'], '^CS$': ['CS'], '^BINGO$': ['BINGO'] },
  parApproach: { '^TDZE$': ['TDZE'], '^X TDZE$': ['X TDZE'], '^TCH$': ['TCH'], '^X TCH$': ['X TCH'], '^DH$': ['DH'], '^X DH$': ['X DH'],
    '^GPA$': ['GPA'], '^X GPA$': ['X GPA'] },
  runwayStatus: { '^OPEN$': ['OPEN'], '^CLSD$': ['CLSD'], '^WORKS$': ['WORKS'], '^INSP$': ['INSP'] },
  runwayUse: { '^USE$': ['USE'], '^ARR$': ['ARR'], '^DEP$': ['DEP'], '^X USE$': ['X USE'] },
  rules: { '^IFR$': ['IFR'], '^X IFR$': ['X IFR'], '^INIT$': ['INIT'], '^SVFR$': ['SVFR'], '^X SVFR$': ['X SVFR'] },
  speed: { '^S\\d{3}[+-]?$': ['S250', 'S250+', 'S250-'], '^M\\d{2}[+-]?$': ['M82', 'M82+', 'M82-'], '^X S$': ['X S'] },
  surface: { '^T$': ['T'], '^HS$': ['HS'], '^CR$': ['CR'], '^HP$': ['HP'], '^X HP$': ['X HP'], '^W$': ['W'], '^TO$': ['TO'], '^X TO$': ['X TO'], '^AB$': ['AB'],
    '^(LD|TG|SG|LA|OPT)$': ['LD', 'TG', 'SG', 'LA', 'OPT'], '^CONT$': ['CONT'], '^LND$': ['LND'], '^PRK$': ['PRK'] },
  vertical: { '^\\d{3}[AB]?$': ['120', '005', '120A', '120B'], '^\\d{1,2}[AB]?$': ['60', '5', '60A'], '^\\d{3}B\\d{3}$': ['080B120'], '^CRZ$': ['CRZ'], '^SID$': ['SID'], '^STAR$': ['STAR'],
    '^OTP$': ['OTP'], '^VFRC$': ['VFRC'], '^PD$': ['PD'], '^E$': ['E'], '^X E$': ['X E'], '^X ALT$': ['X ALT'], '^BD$': ['BD'] },
  vfrService: { '^FF$': ['FF'], '^X FF$': ['X FF'], '^ROS$': ['ROS'], '^X ROS$': ['X ROS'] },
};

test('X goes before a word that can be typed: what it cancels', () => {
  const all = GRAMMARS.flatMap(g => g.tokens.map(t => new RegExp(t)));
  const cancels = Object.values(UNIQUENESS).flatMap(rows => Object.values(rows).flat()).filter(w => w.startsWith('X ')).map(w => w.slice(2));
  assert.ok(cancels.length > 20);
  for (const w of cancels.filter(x => !['S', 'ALT'].includes(x))) assert.ok(all.some(re => re.test(w)), `X ${w} cancels nothing that can be typed`); // typed with their numbers alone: a speed, an altitude
});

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
        const claims = claimsOf(w, g.on);
        if (claims.length !== 1 || claims[0] !== g.name) failures.push(`${w} (${g.name} ${src}) is claimed by [${claims.join(', ')}]`);
      }
    }
  }
  if (failures.length) assert.fail(failures.join('\n'));
});

test('every module the router holds is registered once: each fact grammar, the relations and the answers', () => {
  const names = GRAMMARS.map(g => g.name).sort();
  assert.deepStrictEqual(names, ['airPlan', 'airspaceEntry', 'answer', 'catapult', 'clearance', 'control', 'deckCrew', 'deckFirst', 'deckJets', 'deckLights', 'delta', 'dueRegard', 'emergency',
    'flyingCase', 'frequency', 'landingArea', 'lateral', 'launch', 'ownFormations', 'parApproach', 'pattern', 'radarId', 'recovery', 'relations', 'releaseSwitch',
    'rules', 'runwayStatus', 'runwayUse', 'shipAircraft', 'shipNumbers', 'shipOrder', 'speed', 'surface', 'tanker', 'vertical', 'vfrService']);
});

test('H290: the words of a line and its CW group, and a command read from words', () => {
  const ctx = ctxOf();
  assert.deepStrictEqual(splitAttest(wordsOf(' l090  060 cw ap '), ctx), { words: ['L090', '060'], attest: ['AP'] });
  assert.deepStrictEqual(splitAttest(wordsOf('060'), ctx), { words: ['060'], attest: null });
  assert.deepStrictEqual(parseWords(['060'], ['AP'], ctx), parseEntry('060 CW AP', ctx));
  assert.equal(isExtraWord(parseWords(['S210', '060'], null, ctx)), true);
  assert.equal(isExtraWord(parseWords(['E', 'S210'], null, ctx)), false);
});
