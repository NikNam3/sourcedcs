'use strict';

// deckCrew, a place fact of a ship: who works her deck (ADR 0227). AUTO, the usual: the system respots, keeps spots free and gives catapults, and
// HANDLER may do any of it too. MANUAL: only HANDLER does; what he has begun goes on.
// Kinds: HANDLER `auto`, `hand`.

const { defineFact, checkArgs } = require('../../fact-kit.js');
const { refuse } = require('../../refusal.js');
const { ROLES } = require('../../../facility/roles.js');

const to = (state) => (fact, args) => checkArgs(args) ?? (fact.state === state ? refuse('BAD_TRANSITION', { detail: `it is ${state}` }) : { state, values: {} });
const HANDLER = Object.freeze({ by: 'shipRole', role: ROLES.CV_HANDLER });

module.exports = defineFact({
  name: 'deckCrew',
  placeKinds: ['ship'],
  states: ['AUTO', 'MANUAL'],
  initial: () => ({ state: 'AUTO', values: {} }),
  transitions: { auto: to('AUTO'), hand: to('MANUAL') },
  writers: { auto: HANDLER, hand: HANDLER },
  cites: { auto: 'local', hand: 'local' },
  persist: { version: 1, check: (next) => (Object.keys(next.values).length === 0 ? null : 'deckCrew carries no values') },
});
