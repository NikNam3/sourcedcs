'use strict';

// deckFirst, a place fact of a ship: what HANDLER wants done first on her deck (docs/adr/0239). The deck chief takes it ahead of all other planned work, never ahead of what is urgent (a pilot, a launch, a landing).
// values { first: [side] in that order, walkAskedAt: ms or null }   a FOD walk asked for by hand; it begins once nothing launches or lands
// Kinds: HANDLER `first { side }`, `later { side }`, `walk`, `noWalk`; the world `done { side }` nothing is left to do at that jet, `walked`.

const { defineFact, checkArgs } = require('../../fact-kit.js');
const { refuse } = require('../../refusal.js');
const { ROLES } = require('../../../facility/roles.js');

const HANDLER = Object.freeze({ by: 'shipRole', role: ROLES.CV_HANDLER }), WORLD = Object.freeze({ by: 'world' });
const wrong = (detail) => refuse('BAD_TRANSITION', { detail });
const be = (fact, more) => ({ state: fact.state, values: { ...fact.values, ...more } });

function first(fact, args, ctx) {
  const bad = checkArgs(args, { required: ['side'] });
  if (bad) return bad;
  const { deckJets, deckTeams } = ctx.world.places[ctx.subjectId].facts, jet = deckJets.values.jets[args.side];
  if (!jet) return wrong(`no jet ${args.side}`);
  if (jet.queue === null && jet.state !== 'TOWED' && !deckTeams.values.needs[args.side]?.length) return wrong(`nothing is to be done at ${args.side}`);
  return fact.values.first[0] === args.side ? wrong(`${args.side} is first`) : be(fact, { first: [args.side, ...fact.values.first.filter(s => s !== args.side)] });
}
const without = (fact, args) => checkArgs(args, { required: ['side'] }) ?? (fact.values.first.includes(args.side) ? be(fact, { first: fact.values.first.filter(s => s !== args.side) }) : wrong(`${args.side} is not first`));
const walk = (fact, args, ctx) => checkArgs(args) ?? (fact.values.walkAskedAt === null ? be(fact, { walkAskedAt: ctx.now }) : wrong('it is asked for'));
const noWalk = (fact, args) => checkArgs(args) ?? (fact.values.walkAskedAt === null ? wrong('none is asked for') : be(fact, { walkAskedAt: null }));

function problemOf(v) {
  if (Object.keys(v).sort().join() !== 'first,walkAskedAt') return 'carries exactly { first, walkAskedAt }';
  if (!Array.isArray(v.first) || !v.first.every(s => typeof s === 'string') || new Set(v.first).size !== v.first.length) return 'first';
  return v.walkAskedAt === null || Number.isFinite(v.walkAskedAt) ? null : 'walkAskedAt';
}

module.exports = defineFact({
  name: 'deckFirst',
  placeKinds: ['ship'],
  states: ['KNOWN'],
  initial: () => ({ state: 'KNOWN', values: { first: [], walkAskedAt: null } }),
  transitions: { first, later: without, walk, noWalk, done: without, walked: noWalk },
  writers: { first: HANDLER, later: HANDLER, walk: HANDLER, noWalk: HANDLER, done: WORLD, walked: WORLD },
  cites: { first: 'local', later: 'local', walk: 'CV NATOPS 3.4', noWalk: 'local', done: 'local', walked: 'local' },
  persist: { version: 1, check: ({ values }) => { const problem = problemOf(values); return problem ? `deckFirst ${problem}` : null; } },
});
