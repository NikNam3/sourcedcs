// Throwaway fact modules for the kit's own tests (STATE-MODEL-PLAN-S1 Task 1): a record fact with a migration
// (`demo`), a rules stand-in, a place fact, and two facts shaped like surface (`wheels`, initial needs an argument)
// and control (`holder`, initial needs none). Used by flight-kit.test.mjs and flight-kit-helpers.test.mjs.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { refuse } = require('../../src/flight/refusal.js');
const { defineFact } = require('../../src/flight/fact-kit.js');

// A throwaway fact for the record tests: version 2, whose step from 1 renames values.a to values.b.
export const demo = defineFact({
  name: 'demo', states: ['IDLE', 'BUSY'], initial: () => ({ state: 'IDLE', values: { b: null } }),
  transitions: {
    start: (fact, args) => (typeof args.b === 'number' ? { state: 'BUSY', values: { ...fact.values, b: args.b } } : refuse('BAD_ARGS')),
    stop: (fact) => (fact.state === 'BUSY' ? { state: 'IDLE', values: fact.values } : refuse('BAD_TRANSITION')),
    poke: (fact) => { fact.values.b = 1; return { state: fact.state, values: fact.values }; },
  },
  writers: { start: { by: 'controlHolder' }, stop: [{ by: 'controlHolder' }, { by: 'world' }], poke: { by: 'world' } },
  cites: { start: 'local', stop: 'local', poke: 'local' },
  persist: {
    version: 2,
    check: (next) => (next.values.b === null || typeof next.values.b === 'number' ? null : 'b is not a number'),
    migrate: { 1: (stored) => ({ state: stored.state, values: { b: stored.values.a } }) },
  },
});
export const rulesFake = defineFact({
  name: 'rules', states: ['VFR', 'IFR'], initial: ({ rules }) => ({ state: rules, values: {} }), initialNeeds: ['rules'],
  transitions: { ifr: () => ({ state: 'IFR', values: {} }) }, writers: { ifr: { by: 'world' } }, cites: { ifr: '4-2-8' },
  persist: { version: 1, check: () => null },
});
export const lamp = defineFact({
  name: 'lamp', states: ['OFF', 'ON'], initial: () => ({ state: 'OFF', values: {} }),
  transitions: { on: () => ({ state: 'ON', values: {} }) }, writers: { on: { by: 'runwayOwner' } }, cites: { on: 'local' },
  persist: { version: 1, check: () => null },
});
// like surface: its initial needs `airborne`
export const wheels = defineFact({
  name: 'wheels', states: ['DOWN', 'UP'], initialNeeds: ['airborne'],
  initial: ({ airborne }) => ({ state: airborne ? 'UP' : 'DOWN', values: {} }),
  transitions: { up: () => ({ state: 'UP', values: {} }) }, writers: { up: { by: 'world' } }, cites: { up: 'local' },
  persist: { version: 1, check: () => null },
});
// like control: no holder means NONE, so its initial needs nothing
export const holder = defineFact({
  name: 'holder', states: ['NONE', 'HELD'],
  initial: ({ holder: h } = {}) => (h ? { state: 'HELD', values: { holder: h } } : { state: 'NONE', values: { holder: null } }),
  transitions: { take: () => ({ state: 'HELD', values: {} }) }, writers: { take: { by: 'anyPosition' } }, cites: { take: 'H213' },
  persist: { version: 1, check: () => null },
});
