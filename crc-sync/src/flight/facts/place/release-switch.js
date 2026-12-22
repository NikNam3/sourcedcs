'use strict';

// releaseSwitch, a place fact of one runway end (`<ICAO>/<end>`, docs/wip/DES-STATE-MODEL.md §6.2, §5.10): AUTO (a
// standing release) or REQUIRED (every departure off this end waits for the release owner's release, 7110.65 4-3-4).
// The release owner sets it (H202: the receiver of departures, `release` on that route); the world turns it back to
// AUTO when the field's last release Position leaves (H189). The start-up grace before that revert (H190) is the
// store's (stage 2), not this machine's. world-reads.js releaseSwitchOf(world, end) reads this fact.

const { defineFact, checkArgs } = require('../../fact-kit.js');
const { refuse } = require('../../refusal.js');

const STATES = ['AUTO', 'REQUIRED'];

function set(fact, args) {
  const bad = checkArgs(args, { required: ['mode'] });
  if (bad) return bad;
  if (!STATES.includes(args.mode)) return refuse('BAD_ARGS', { detail: `unknown mode ${args.mode}` });
  return { state: args.mode, values: {} };
}

function revert(fact, args) {
  const bad = checkArgs(args, {});
  if (bad) return bad;
  if (fact.state !== 'REQUIRED') return refuse('BAD_TRANSITION', { detail: `${fact.state} -> AUTO` });
  return { state: 'AUTO', values: {} };
}

module.exports = defineFact({
  name: 'releaseSwitch',
  placeKinds: ['runwayEnd'],
  states: STATES,
  initial: () => ({ state: 'AUTO', values: {} }),
  transitions: { set, revert },
  writers: { set: { by: 'releaseOwner' }, revert: { by: 'world' } },
  cites: { set: '4-3-4; H202', revert: 'H189' },
  persist: {
    version: 1,
    check: (next) => (Object.keys(next.values).length === 0 ? null : 'releaseSwitch carries no values'),
  },
});
