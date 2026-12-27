// What a simulated pilot does with every command of docs/strip-commands.md (src/flight/pilot-word.js; docs/adr/0214): typed on
// simulated flights in the states below, at Positions that may, and held against the word of its transition:
//   CANNOT   refused, PILOT_UNABLE
//   FLIES    where it was taken the aircraft flies another way or level or speed than before (cleared-path.js), and the
//            pilot has words for it (voices/phrases.js)
//   SAYS     the same way, and words
//   NOTHING  the same way, and no words
// Twice: for an overflight, and for one made to land at the field (ADR 0218).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { engineWorld, engineCtx } from './helpers/flight-engine-world.mjs';
import { firstCells, ruleCells, placeOf } from './helpers/strip-commands.mjs';
import { INCIRLIK_ROLES } from './helpers/flight-lookups.mjs';

const require = createRequire(import.meta.url);
const { foldLine } = require('../src/flight/line/fold.js');
const { parseEntry } = require('../src/flight/grammar/index.js');
const { pilotWord } = require('../src/flight/pilot-word.js');
const { clearedPath } = require('../src/flight/cleared-path.js');
const { FLIGHT_FACTS } = require('../src/flight/facts/index.js');
const { RELATIONS } = require('../src/flight/relations/index.js');
const { ROLES } = require('../src/facility/roles.js');
const { sameValues } = require('../src/flight/facts/values-check.js');
const { isRefusal } = require('../src/flight/refusal.js');
const { readbackOf, isSame, QUIET } = require('../src/voices/phrases.js');
const { spokenName } = require('../src/voices/words.js');

const POINTS = { TARSU: { lat: 37, lon: 34 }, KEMER: { lat: 37, lon: 35 }, ERGEP: { lat: 37, lon: 36 }, MANAZ: { lat: 38, lon: 36 }, LTAG: { lat: 37, lon: 35.4 } };
const pointOf = (name) => POINTS[name] ?? null;
const AREAS = { MOAE: { rule: 'BLOCK', hot: [] } };
/** Where the simulated flight is to land: null for an overflight. */
let f1LandsAt = null;
const CHART = { starts: [{ name: 'HI', fix: 'TARSU' }, { name: 'LO', fix: 'KEMER' }] };
const lookups = { fixes: ['ERGEP'], roles: { ...INCIRLIK_ROLES, LTAA15L: ROLES.CTR }, aircraft: (id) => ({ simulated: id === 'f1', landsAt: f1LandsAt }),
  procedure: (type) => (['TAC', 'ILS', 'LOC'].includes(type) ? CHART : null),
  airspace: (id) => AREAS[id] ?? null };
const ctxOf = (world) => ({ ...engineCtx(lookups, Date.UTC(2026, 11, 16, 12)), world });

const HOLD = { fix: 'KEMER', dir: 'N', legNm: 10, legMin: null, turns: 'R', efc: 1, noDelay: false, via: null };
const IN_THE_AIR = { surface: ['AIRBORNE'], clearance: ['CLEARED', { asFiled: true, limit: 'LTAG', destination: 'LTAG' }], lateral: ['ROUTE', { route: ['TARSU', 'KEMER', 'ERGEP', 'MANAZ'] }],
  vertical: ['ASSIGNED', { alt: 350 }] };
/** The states a command is typed in; it has to be taken in one of them. */
const STATES = Object.freeze({
  'on its route': {},
  'with everything assigned': { vertical: ['ASSIGNED', { alt: 350, expectAlt: 390 }], speed: ['ASSIGNED', { kt: 280 }], lateral: ['VECTORED', { route: ['KEMER', 'ERGEP'], heading: 40, instruction: { kind: 'heading', heading: 40, turn: null, alt: null } }] },
  holding: { lateral: ['HOLDING', { route: ['KEMER', 'ERGEP'], hold: HOLD, instruction: { kind: 'hold' } }] },
  'called by the next Position': { frequency: ['SENT', { position: 'AP', mode: 'CONTACT' }] },
  'in distress': { emergency: ['MAYDAY'] },
  'on final': { pattern: ['INBOUND'], lateral: ['APPROACH_CLEARED', { route: ['KEMER'], approach: { type: 'ILS', start: 'LO', runwayEnd: 'LTAG/05', straightIn: false, circling: false,
    sidestep: false, maintainUntilEstablished: null, joins: null }, instruction: { kind: 'approach', type: 'ILS', runwayEnd: 'LTAG/05' } }], vertical: ['ASSIGNED', { alt: 40 }] },
  'before its clearance': { clearance: ['NONE', { asFiled: false }], surface: ['PARKED'], vertical: ['ASSIGNED', {}], lateral: ['ROUTE', { route: [] }] },
});
/** On an approach the way is the chart's (flight/approach-path.js), not the route's. */
const APPROACHING = ['APPROACH_CLEARED', 'MISSED_APPROACH'];
const WORDS = { transitionAltFt: 10_000, altFt: 35_000, unable: [], leavingFix: null, callsign: 'REACH ONE', nameOf: (p) => p, mhzOf: () => 300, placeName: spokenName };

/** The command typed on f1 in every state, by every Position: `{ kinds, words, refusals, taken: [{ isChanged, isSameWay, text }] }`. */
function typed(text) {
  const out = { kinds: new Set(), words: new Set(), refusals: new Set(), taken: [] };
  for (const facts of Object.values(STATES)) {
    for (const hat of ['AP', 'LC', 'GC', 'CD']) {
      const world = engineWorld({ f1: { ...IN_THE_AIR, control: ['HELD', { holder: hat }], ...facts }, f2: { ...IN_THE_AIR, control: ['HELD', { holder: hat }] } });
      world.flights.f2.callsign = 'COLT21';
      const ctx = ctxOf(world);
      const parsed = parseEntry(text, { ...ctx, subjectId: 'f1', hat });
      if (isRefusal(parsed)) { out.refusals.add(parsed.refusal); continue; }
      if (parsed.fact) out.kinds.add(`${parsed.fact} ${parsed.kind}`);
      const mod = parsed.fact ? FLIGHT_FACTS[parsed.fact] : RELATIONS[parsed.relation];
      if (mod) out.words.add(pilotWord(mod, parsed.kind, parsed.args, { role: { visualSep: 'flight', follow: 'follower' }[parsed.relation] ?? 'flight', lookups: ctx.lookups, aircraft: ctx.lookups.aircraft('f1') }));
      const got = foldLine(world, { hat, sessionHats: [hat], subjectId: 'f1', text, basedOn: null, anyHat: true }, ctx);
      if (got.refusal) { out.refusals.add(got.refusal.refusal); continue; }
      const [was, now] = [world.flights.f1.facts, got.steps.at(-1).world.flights.f1.facts];
      const changed = Object.keys(now).filter(f => now[f].version !== was[f].version && !QUIET.includes(f)
        && !(f === 'frequency' && now[f].state !== was[f].state && sameValues(now[f].values, was[f].values))); // only confirmed
      const way = (f) => JSON.stringify([clearedPath(f, null, pointOf), APPROACHING.includes(f.lateral.state) && [f.lateral.state, f.lateral.values.approach]]);
      out.taken.push({ isChanged: changed.length > 0, isSameWay: way(was) === way(now), text: readbackOf(Object.fromEntries(changed.map(f => [f, isSame(was[f], now[f]) ? null : was[f]])), now, WORDS).text });
    }
  }
  return out;
}
/** A clearance of what the aircraft flies already: as filed, to its destination. */
const SAME_WAY = Object.freeze(['C', 'C LTAG']);

/** Taken in none of the states above, each with why: a request, a relation, an area or a route they have not, a hold without its EFC. */
const NOT_REACHED = Object.freeze({
  'HO LTAA15L': 'NO_ROUTE', 'HO LTAA15L @KEMER': 'NO_ROUTE', 'HO LTAA15L NR': 'NO_ROUTE', PU: 'BAD_TRANSITION', UN: 'REQUEST_CLOSED', SB: 'REQUEST_CLOSED',
  AB: 'BAD_TRANSITION', LND: 'BAD_TRANSITION', PRK: 'BAD_TRANSITION', IFR: 'BAD_TRANSITION', 'X FF': 'BAD_TRANSITION', 'X ROS': 'BAD_TRANSITION', 'X DUE': 'BAD_TRANSITION',
  'X VS': 'UNKNOWN_SUBJECT', 'X FLW': 'UNKNOWN_SUBJECT', 'X MARSA': 'UNKNOWN_SUBJECT', 'X FORM COLT21': 'UNKNOWN_SUBJECT',
  'TKR MAULER61': 'UNKNOWN_SUBJECT', 'HAWK MAULER61': 'UNKNOWN_SUBJECT', 'X TKR': 'UNKNOWN_SUBJECT',
  'ENT MOAE': 'AIRSPACE_COLD', 'ENT MOAE 210': 'AIRSPACE_COLD', 'ENT B': 'UNKNOWN_AIRSPACE', 'X ENT MOAE': 'BAD_TRANSITION', 'H KEMER': 'HOLD_NEEDS_EFC',
});

/** Never typed: a clearance that cancels a speed clears it by an effect (5-7-1 e), the world ends one at its mile of the final. */
const NOT_TYPED = Object.freeze(['speed clear', 'speed reached']);

const COMMANDS = [...new Set([...firstCells, ...ruleCells])].filter(c => placeOf(c) === null);

for (const [kindOfFlight, landsAt] of [['an overflight', null], ['one made for the field', 'LTAG']]) {
  f1LandsAt = landsAt;
  const results = new Map(COMMANDS.map(c => [c, typed(c)]));
  const wordOf = (c) => [...results.get(c).words].join('/');
  const withWord = (word) => COMMANDS.filter(c => wordOf(c) === word && !Object.hasOwn(NOT_REACHED, c));

  test(`${kindOfFlight}: every command has one word, and is taken in one of the states or refused for a reason named here`, () => {
    const none = COMMANDS.filter(c => results.get(c).taken.length === 0 && wordOf(c) !== 'CANNOT');
    assert.deepEqual(none.sort(), Object.keys(NOT_REACHED).sort());
    for (const c of none) assert.ok(results.get(c).refusals.has(NOT_REACHED[c]) && (c === 'H KEMER' || ['NOTHING', ''].includes(wordOf(c))), `${c}: ${[...results.get(c).refusals]}`);
    for (const c of COMMANDS) assert.ok(results.get(c).words.size <= 1, `${c}: ${wordOf(c)}`);
  });

  test(`${kindOfFlight}: every FLIES and SAYS of the flight facts is typed by one of the commands`, () => {
    const typedKinds = new Set(COMMANDS.flatMap(c => [...results.get(c).kinds]));
    const isSaid = (entry) => entry !== 'NOTHING' && entry !== 'CANNOT';
    const said = Object.values(FLIGHT_FACTS).flatMap(mod => Object.keys(mod.pilot).filter(k => isSaid(mod.pilot[k])).map(k => `${mod.name} ${k}`));
    assert.deepEqual(said.filter(k => !typedKinds.has(k)), NOT_TYPED);
  });

  test(`${kindOfFlight}: CANNOT is refused, always and for that reason`, () => {
    assert.ok(withWord('CANNOT').length > 30);
    for (const c of withWord('CANNOT')) assert.deepEqual([results.get(c).taken, [...results.get(c).refusals]], [[], ['PILOT_UNABLE']], c);
    for (const c of COMMANDS) if (wordOf(c) !== 'CANNOT') assert.ok(!results.get(c).refusals.has('PILOT_UNABLE'), c);
  });

  test(`${kindOfFlight}: FLIES changes what the aircraft flies, and is read back`, () => {
    for (const c of withWord('FLIES').filter(c => !SAME_WAY.includes(c))) assert.ok(results.get(c).taken.some(t => !t.isSameWay), `${c}: the same way`);
    for (const c of withWord('FLIES')) for (const t of results.get(c).taken) assert.ok(t.text, `${c}: no words`);
  });

  test(`${kindOfFlight}: SAYS is answered and changes nothing, NOTHING neither`, () => {
    for (const c of withWord('SAYS')) {
      const { taken } = results.get(c);
      assert.ok(taken.some(t => t.text), c);
      // on a handoff route it is only an offer yet: the pilot hears of it once it is accepted
      for (const t of taken) assert.ok(t.isSameWay && (t.text !== null || !t.isChanged), `${c}: ${JSON.stringify(t)}`);
    }
    for (const c of withWord('NOTHING')) for (const t of results.get(c).taken) assert.ok(t.isSameWay && t.text === null, `${c}: ${JSON.stringify(t)}`);
  });
}
