'use strict';

// deckLights, a place fact of a ship: what her flight deck lighting is set for (docs/adr/0235). The Air Boss has it (CV NATOPS 6.5). AUTO, the usual:
// DCS lights her for the hour and what she does. DCS is told by flight-runtime/ships/deck-lights.js.
// Kinds: PRIFLY `auto`, `off`, `nav`, `launch`, `recovery`.

const { defineFact, checkArgs } = require('../../fact-kit.js');
const { refuse } = require('../../refusal.js');
const { ROLES } = require('../../../facility/roles.js');

const STATES = Object.freeze(['AUTO', 'OFF', 'NAV', 'LAUNCH', 'RECOVERY']);
const to = (state) => (fact, args) => checkArgs(args) ?? (fact.state === state ? refuse('BAD_TRANSITION', { detail: `the deck lights are ${state}` }) : { state, values: {} });
const perState = (of) => Object.fromEntries(STATES.map(s => [s.toLowerCase(), of(s)]));
const AIR_BOSS = Object.freeze({ by: 'shipRole', role: ROLES.CV_PRIFLY });

module.exports = defineFact({
  name: 'deckLights',
  placeKinds: ['ship'],
  states: STATES,
  initial: () => ({ state: 'AUTO', values: {} }),
  transitions: perState(to),
  writers: perState(() => AIR_BOSS),
  cites: perState(() => 'local'),
  persist: { version: 1, check: (next) => (Object.keys(next.values).length === 0 ? null : 'deckLights carries no values') },
});
