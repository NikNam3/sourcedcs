'use strict';

// deckFirst, a place fact of a ship: what HANDLER wants done first on her deck (docs/adr/0239). The deck chief takes it ahead of all other planned work, never ahead of what is urgent (a pilot, a launch, a landing).
// values { first: [side] in that order, walkAskedAt: ms or null, remove: { unit: askedAt }, again: [side] }
//   walkAskedAt  a FOD walk asked for by hand; it begins once nothing launches or lands
//   remove       pilots' aircraft that are to go, by DCS's unit: warned, and a minute later taken off the deck (flight-runtime/ships/deck/left-standing.js)
//   again        the crew lets go of that pilot and begins anew from where he stands
// Kinds: HANDLER `first { side }`, `later { side }`, `walk`, `noWalk`; `remove { side }`, `keep { side }`, `again { side }`; the world `done { side }` nothing is left to do at that jet, `walked`, `gone { unit }`, `begun`.

const { defineFact, checkArgs } = require('../../fact-kit.js');
const { refuse } = require('../../refusal.js');
const { shipAircraftOf } = require('../../ship-aircraft/reads.js');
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

/** The unit of the pilot's aircraft with that side number on her deck, or of that id while nobody gave it one; else null. */
function pilotOf(ctx, side) {
  const jet = ctx.world.places[ctx.subjectId].facts.deckJets.values.jets[side], unit = shipAircraftOf(ctx.world, ctx.subjectId).find(a => (a.side === side || (a.side === null && a.id === side)) && a.unit !== null)?.unit ?? (jet?.state === 'OUT' ? jet.unit : null);
  return unit !== null && ctx.lookups.deckUnits(ctx.subjectId).here.some(u => u.unit === unit) ? unit : null;
}
const ofPilot = (then) => (fact, args, ctx) => {
  const bad = checkArgs(args, { required: ['side'] }), unit = bad ? null : pilotOf(ctx, args.side);
  return bad ?? (unit === null ? wrong(`no pilot in ${args.side} on deck`) : then(fact, args, ctx, unit));
};
const remove = ofPilot((fact, { side }, ctx, unit) => (fact.values.remove[unit] !== undefined ? wrong(`${side} is to go`) : be(fact, { remove: { ...fact.values.remove, [unit]: ctx.now } })));
const stays = (fact, unit) => { const { [unit]: at, ...rest } = fact.values.remove; return at === undefined ? wrong('it is not to go') : be(fact, { remove: rest }); };
const keep = ofPilot((fact, _, ctx, unit) => stays(fact, unit));
const gone = (fact, args) => checkArgs(args, { required: ['unit'] }) ?? stays(fact, args.unit);
const again = ofPilot((fact, args, ctx, unit) => {
  const { jets } = ctx.world.places[ctx.subjectId].facts.deckJets.values, side = Object.keys(jets).find(s => jets[s].state === 'OUT' && jets[s].unit === unit); // the deck knows him by the jet of the wing he took
  if (side === undefined) return wrong(`the crew does nothing for ${args.side}`);
  return fact.values.again.includes(side) ? wrong(`${args.side} begins anew`) : be(fact, { again: [...fact.values.again, side] });
});
const begun = (fact, args) => checkArgs(args) ?? (fact.values.again.length ? be(fact, { again: [] }) : wrong('nobody begins anew'));

const isSides = (list) => Array.isArray(list) && list.every(s => typeof s === 'string') && new Set(list).size === list.length;
function problemOf(v) {
  if (Object.keys(v).sort().join() !== 'again,first,remove,walkAskedAt') return 'carries exactly { first, walkAskedAt, remove, again }';
  if (!isSides(v.first)) return 'first';
  if (!isSides(v.again)) return 'again';
  if (v.remove === null || typeof v.remove !== 'object' || !Object.entries(v.remove).every(([unit, at]) => Number(unit) > 0 && Number.isFinite(at))) return 'remove';
  return v.walkAskedAt === null || Number.isFinite(v.walkAskedAt) ? null : 'walkAskedAt';
}

module.exports = defineFact({
  name: 'deckFirst',
  placeKinds: ['ship'],
  states: ['KNOWN'],
  initial: () => ({ state: 'KNOWN', values: { first: [], walkAskedAt: null, remove: {}, again: [] } }),
  transitions: { first, later: without, walk, noWalk, remove, keep, again, done: without, walked: noWalk, gone, begun },
  writers: { first: HANDLER, later: HANDLER, walk: HANDLER, noWalk: HANDLER, remove: HANDLER, keep: HANDLER, again: HANDLER, done: WORLD, walked: WORLD, gone: WORLD, begun: WORLD },
  cites: { first: 'local', later: 'local', walk: 'CV NATOPS 3.4', noWalk: 'local', remove: 'local', keep: 'local', again: 'local', done: 'local', walked: 'local', gone: 'local', begun: 'local' },
  persist: { version: 1, check: ({ values }) => { const problem = problemOf(values); return problem ? `deckFirst ${problem}` : null; } },
});
