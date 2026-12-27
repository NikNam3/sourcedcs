'use strict';

// landingArea, a place fact of a ship: may jets land (CV NATOPS 6.5; state page machine D). The Air Boss decides; the world
// closes it when the window is over or the ship turns, and turns it FOUL for a moment after each landing. Not runwayStatus:
// a runway is never "ready", and its CLOSED means works. What stands in it is measured, not stored here.
//   CLOSED  nobody lands · FOUL  not ready, `why`: PREPARED, HAND (`until` when, his guess), LANDING · READY  jets may land
// Kinds: PRIFLY `prepare`, `ready`, `foul { minutes }`, and `minWind { kt }` in any state (the wind down the landing area the
// ship must make, asked of the bridge, 5.2.2); the world `landed`, `cleared` (only a landing's FOUL ends by itself), `close`.
// The world prepares it too, once she is on her course for a recovery and nothing stands in it (ship/due.js); the green stays the Air Boss's.
// READY needs her window running, the ship STEADY, every catapult the landing area crosses SECURED, and no jet parked in it or towed across.

const { defineFact, checkArgs } = require('../../fact-kit.js');
const { refuse } = require('../../refusal.js');
const { ROLES } = require('../../../facility/roles.js');
const { LIMITS, MINUTE_MS } = require('../../ship/limits.js');
const { lands } = require('../../ship/windows.js');
const { deckOf, inLandingArea } = require('../../ship/deck/room.js');
const { isRecoveryNear, runningWindow, launchingCatapults } = require('../../ship/reads.js');

const WHYS = Object.freeze(['PREPARED', 'HAND', 'LANDING']);
const within = ({ min, max }, n) => Number.isInteger(n) && n >= min && n <= max;
const isSteady = (ctx) => ctx.lookups.shipMotion(ctx.subjectId)?.state === 'STEADY';
const no = (code, detail) => refuse(code, { detail });

/** A kind from one of `from`: strict args, then `next`. */
const kind = (from, next, required = []) => (fact, args, ctx) => checkArgs(args, { required })
  ?? (from.includes(fact.state) ? next(fact, args, ctx) : no('BAD_TRANSITION', `the landing area is ${fact.state}`));
const be = (state, fact, why = null, until = null) => ({ state, values: { ...fact.values, why, until } });

/** On one that is not ready it changes nothing: she may have prepared it in the same second. */
const prepare = kind(['CLOSED', 'FOUL'], (fact, args, ctx) => (fact.state === 'FOUL' ? { state: fact.state, values: fact.values } : isRecoveryNear(ctx.world, ctx.subjectId, ctx.now) ? be('FOUL', fact, 'PREPARED')
  : no('NO_WINDOW_OPEN', `no recovery within ${LIMITS.prepareMin} minutes`)));

/** Why jets may not land as the world is, or null. */
function readyProblem(ctx) {
  const w = runningWindow(ctx.world, ctx.subjectId);
  if (!w || !lands(w)) return no('NO_WINDOW_OPEN', 'no window for a recovery is open');
  if (!isSteady(ctx)) return no('SHIP_NOT_STEADY', 'the ship is not steady on her course');
  const inTheWay = launchingCatapults(ctx.world, ctx.subjectId, ctx.lookups).filter(id => !ctx.lookups.isClearOfLandingArea(id));
  if (inTheWay.length) return no('CATAPULTS_IN_USE', inTheWay.join(', '));
  const deck = deckOf(ctx.world, ctx.subjectId, ctx.lookups), jets = deck ? inLandingArea(deck) : [];
  return jets.length ? no('LANDING_AREA_FOUL', jets.map(j => j.side ?? 'a jet').join(', ')) : null;
}
const ready = kind(['FOUL'], (fact, args, ctx) => readyProblem(ctx) ?? be('READY', fact));

const foul = kind(['READY', 'FOUL'], (fact, args, ctx) => (within(LIMITS.foulMin, args.minutes)
  ? be('FOUL', fact, 'HAND', ctx.now + args.minutes * MINUTE_MS)
  : no('BAD_ARGS', `minutes are ${LIMITS.foulMin.min} to ${LIMITS.foulMin.max}`)), ['minutes']);

const landed = kind(['READY'], (fact) => be('FOUL', fact, 'LANDING'));
const cleared = kind(['FOUL'], (fact) => (fact.values.why === 'LANDING' ? be('READY', fact) : no('BAD_TRANSITION', `foul by ${fact.values.why}`)));
const close = kind(['FOUL', 'READY'], (fact) => be('CLOSED', fact));

function minWind(fact, args) {
  const bad = checkArgs(args, { required: ['kt'] });
  if (bad) return bad;
  const { min, max } = LIMITS.minWindKt;
  return within(LIMITS.minWindKt, args.kt) ? { state: fact.state, values: { ...fact.values, minWindKt: args.kt } } : no('BAD_ARGS', `${min} to ${max} knots`);
}

function check({ state, values }) {
  if (Object.keys(values).sort().join() !== 'minWindKt,until,why') return 'landingArea carries exactly { why, until, minWindKt }';
  if (!within(LIMITS.minWindKt, values.minWindKt)) return `landingArea minWindKt ${values.minWindKt}`;
  if (state === 'FOUL' ? !WHYS.includes(values.why) : values.why !== null) return `landingArea ${state} why ${values.why}`;
  return (values.why === 'HAND' ? Number.isFinite(values.until) : values.until === null) ? null : `landingArea until ${values.until}`;
}

const PRIFLY = Object.freeze({ by: 'shipRole', role: ROLES.CV_PRIFLY });
const WORLD = Object.freeze({ by: 'world' });

module.exports = defineFact({
  name: 'landingArea',
  placeKinds: ['ship'],
  states: ['CLOSED', 'FOUL', 'READY'],
  initial: () => ({ state: 'CLOSED', values: { why: null, until: null, minWindKt: LIMITS.minWindKt.usual } }),
  transitions: { prepare, ready, foul, minWind, landed, cleared, close },
  writers: { prepare: [PRIFLY, WORLD], ready: PRIFLY, foul: PRIFLY, minWind: PRIFLY, landed: WORLD, cleared: WORLD, close: WORLD },
  cites: { prepare: 'CV NATOPS 6.5', ready: 'CV NATOPS 6.5', foul: 'CV NATOPS 6.5.3', minWind: 'CV NATOPS 5.2.2', landed: 'CV NATOPS 6.5.3',
    cleared: 'CV NATOPS 6.5.3', close: 'local' },
  mayStand: (next, ctx) => (next.state === 'READY' ? readyProblem(ctx) : null),
  persist: { version: 1, check },
});
