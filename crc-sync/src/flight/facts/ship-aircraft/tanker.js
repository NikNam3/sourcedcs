'use strict';

// tanker, a fact of a ship aircraft: it is a recovery tanker (state page machine G; CV NATOPS 6.10; ADR 0225). Every aircraft at a ship
// carries it, NONE for all but the tanker. Where it flies is its pilot's (flight-runtime/ships/tanker/), never here.
//   NONE  no tanker · UNCHECKED  its hose has not been tried · SWEET  the hose works · SOUR  it does not
// values { window, fuelLb, giveLb }: the recovery it is for (ship/tankers.js), what it has and what it can give, null until it says so.
// Kinds: the world `assign { window }`, `serve { window }` (another recovery), `report { fuelLb, giveLb }`, `sweet`; DEPARTURE `sour`.

const { defineFact, checkArgs } = require('../../fact-kit.js');
const { refuse } = require('../../refusal.js');
const { ROLES } = require('../../../facility/roles.js');
const { keysProblem, textOrNull, firstProblem } = require('../values-check.js');

const TANKERS = Object.freeze(['UNCHECKED', 'SWEET', 'SOUR']);
const EMPTY = Object.freeze({ window: null, fuelLb: null, giveLb: null });

const isPounds = (x) => Number.isInteger(x) && x >= 0;
const isWindow = (x) => typeof x === 'string' && x.length > 0;
const be = (state, values) => ({ state, values });

/** A kind from one of `from`: strict args, then `next`. */
const kind = (from, next, required = []) => (fact, args) => checkArgs(args, { required })
  ?? (from.includes(fact.state) ? next(fact.values, args, fact.state) : refuse('BAD_TRANSITION', { detail: `it is ${fact.state}` }));
const forWindow = (next) => (v, args, state) => (isWindow(args.window) ? next(v, args, state) : refuse('BAD_ARGS', { detail: 'window is a window\'s id' }));

const assign = kind(['NONE'], forWindow((v, { window }) => be('UNCHECKED', { ...EMPTY, window })), ['window']);
const serve = kind(TANKERS, forWindow((v, { window }, state) => be(state, { ...v, window })), ['window']);
const report = kind(TANKERS, (v, { fuelLb, giveLb }, state) => (isPounds(fuelLb) && isPounds(giveLb)
  ? be(state, { ...v, fuelLb, giveLb }) : refuse('BAD_ARGS', { detail: 'pounds' })), ['fuelLb', 'giveLb']);
const sweet = kind(['UNCHECKED'], (v) => be('SWEET', v));
const sour = kind(['UNCHECKED', 'SWEET'], (v) => be('SOUR', v));

function check({ state, values: v }) {
  const problem = firstProblem(keysProblem(v, Object.keys(EMPTY)), textOrNull('window', v.window));
  if (problem) return `tanker ${problem}`;
  if (![v.fuelLb, v.giveLb].every(x => x === null || isPounds(x))) return 'tanker fuelLb or giveLb';
  if (state === 'NONE') return Object.values(v).every(x => x === null) ? null : 'tanker NONE with values';
  return v.window === null ? `tanker ${state} for no recovery` : null;
}

const WORLD = Object.freeze({ by: 'world' });
const PACKAGE_CHECK = 'CV NATOPS 6.10';

module.exports = defineFact({
  name: 'tanker',
  states: ['NONE', ...TANKERS],
  initial: () => be('NONE', EMPTY),
  transitions: { assign, serve, report, sweet, sour },
  writers: { assign: WORLD, serve: WORLD, report: WORLD, sweet: WORLD, sour: Object.freeze({ by: 'shipRole', role: ROLES.CV_DEP }) },
  cites: { assign: 'local', serve: 'local', report: PACKAGE_CHECK, sweet: PACKAGE_CHECK, sour: PACKAGE_CHECK },
  persist: { version: 1, check },
});
