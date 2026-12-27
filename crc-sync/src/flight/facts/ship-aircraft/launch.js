'use strict';

// launch, a fact of a ship aircraft: its place on the launch list and its way out (state page machine O; CV NATOPS 5.1, 5.13, 7.1;
// ADR 0220). Where the aircraft is stays the flight's `surface`, its altitude `vertical`, its approach home `recovery`.
//   NONE          not on the list, or under way (`offAt`: when it left the deck; a visitor never did)
//   LISTED        on the list · UP_AND_READY  the pilot has said so
//   LAUNCHED      off the deck · POPEYE  in cloud at the top of its climb · ON_TOP  above the clouds · KILO  ready for its mission
// values { event, order, catapult, told, hold, offAt, byHand }: the plan stays with it after the launch, for the boards; `told` (TAXI) and
// `hold` are marks, only on deck; `byHand` is what HANDLER said last, which the system leaves so: OFF (he took it off the list) or DOWN
// (broken, until the pilot is up and ready or HANDLER gives it a catapult), else null.
// Kinds: HANDLER `list`, `delist`, `plan { event?, order?, catapult? }` (lists it too), `down` (broken), `tell`, and the world the same while the deck works by itself (ship/deck-launch.js); PRIFLY `hold`,
// `release`, `ready`; the world `off` (always believed); DEPARTURE `popeye`, `onTop`, `kilo`; effects `leave` (it is somebody
// else's, or on its way back), `nextLaunch { event }` (its window is over and it still stands there) and `join { event }`: one without an event
// goes in the next launch; its catapult stays unless others land across it then. Who has an event keeps it, and who was taken off the list stays
// off: no word takes the event alone away, so nothing HANDLER said is undone.

const { defineFact, checkArgs } = require('../../fact-kit.js');
const { refuse } = require('../../refusal.js');
const { ROLES } = require('../../../facility/roles.js');
const { launches, isOver } = require('../../ship/windows.js');
const { windowsOf, openWindow } = require('../../ship/reads.js');
const { isOnDeck } = require('../../ship-aircraft/reads.js');
const { keysProblem, numberOrNull, textOrNull, firstProblem } = require('../values-check.js');

const ON_DECK = Object.freeze(['LISTED', 'UP_AND_READY']);
const IN_THE_AIR = Object.freeze(['LAUNCHED', 'POPEYE', 'ON_TOP', 'KILO']);
const EMPTY = Object.freeze({ event: null, order: null, catapult: null, told: false, hold: false, offAt: null, byHand: null });
const PLAN_KEYS = Object.freeze(['event', 'order', 'catapult']);

const isNumber = (x) => Number.isInteger(x) && x >= 1 && x <= 99;
const wrong = (detail) => refuse('BAD_TRANSITION', { detail });
const be = (state, values) => ({ state, values });
const shipOf = (ctx) => ctx.world.shipAircraft[ctx.subjectId].ship;

/** A kind from one of `from`: strict args, then `next`. */
const kind = (from, next, spec = {}) => (fact, args, ctx) => checkArgs(args, spec)
  ?? (from.includes(fact.state) ? next(fact.values, args, ctx, fact.state) : wrong(`it is ${fact.state}`));

/** Why it may not stand on the list, or null. What the system lists (it landed to go again) it knows to be on deck. */
function listProblem(ctx) {
  if (ctx.source !== 'controller') return null;
  return isOnDeck(ctx.world, ctx.world.shipAircraft[ctx.subjectId]) ? null : wrong('it is not on deck');
}
const list = kind(['NONE'], (v, args, ctx) => listProblem(ctx) ?? be('LISTED', EMPTY));
const delist = kind(ON_DECK, () => be('NONE', { ...EMPTY, byHand: 'OFF' }));

/** The window it goes in: its event's, else the one that is open. */
function windowFor(world, ship, event) {
  const its = event === null ? null : windowsOf(world, ship).find(w => w.event === event && launches(w) && !isOver(w));
  return its ?? openWindow(world, ship);
}

/** Why it may not go from that catapult, or null: while others land, only one clear of the landing area (CV NATOPS 6.5, 6.7). */
function catapultProblem({ catapult, event }, ctx) {
  if (catapult === null) return null;
  const ship = shipOf(ctx);
  if (!ctx.lookups.catapultsOf(ship).includes(catapult)) return refuse('BAD_ARGS', { detail: `${catapult} is no catapult of ${ship}` });
  return windowFor(ctx.world, ship, event)?.kind === 'BOTH' && ctx.lookups.isClearOfLandingArea(catapult) !== true
    ? refuse('CATAPULT_NOT_CLEAR', { detail: catapult }) : null;
}

const plan = kind(['NONE', ...ON_DECK], (v, args, ctx, state) => {
  if (!PLAN_KEYS.some(k => args[k] !== undefined)) return refuse('BAD_ARGS', { detail: PLAN_KEYS.join(', ') });
  if (['event', 'order'].some(k => args[k] !== undefined && !isNumber(args[k]))) return refuse('BAD_ARGS', { detail: 'event and order are 1 to 99' });
  const now = state === 'NONE' ? EMPTY : v;
  const next = { ...now, ...args };
  const no = (state === 'NONE' ? listProblem(ctx) : null) ?? (args.event === undefined && args.catapult === undefined ? null : catapultProblem(next, ctx));
  return no ?? be(state === 'NONE' ? 'LISTED' : state, { ...next, told: next.catapult === now.catapult && now.told, byHand: args.catapult === undefined ? next.byHand : null });
}, { optional: PLAN_KEYS });

const hold = kind(ON_DECK, (v, args, ctx, state) => (v.hold ? wrong('it is on HOLD') : be(state, { ...v, hold: true })));
const release = kind(ON_DECK, (v, args, ctx, state) => (v.hold ? be(state, { ...v, hold: false }) : wrong('it is not on HOLD')));
const ready = kind(['LISTED'], (v) => be('UP_AND_READY', { ...v, byHand: null }));
const down = kind(ON_DECK, (v) => be('LISTED', { ...v, catapult: null, told: false, byHand: 'DOWN' }));
const tell = kind(ON_DECK, (v, args, ctx, state) => {
  if (v.catapult === null) return wrong('it has no catapult');
  if (v.hold) return wrong('it is on HOLD');
  return v.told ? wrong('it is told') : be(state, { ...v, told: true });
});

const off = kind(['NONE', ...ON_DECK], (v, args, ctx) => be('LAUNCHED', { ...v, told: false, hold: false, byHand: null, offAt: ctx.now }));
const popeye = kind(['LAUNCHED'], (v) => be('POPEYE', v));
const onTop = kind(['LAUNCHED', 'POPEYE'], (v) => be('ON_TOP', v));
const kilo = kind(['LAUNCHED', 'ON_TOP'], (v) => be('KILO', v));
const leave = kind([...ON_DECK, ...IN_THE_AIR], (v) => be('NONE', { ...EMPTY, offAt: v.offAt }));
const nextLaunch = kind(ON_DECK, (v, { event }, ctx, state) => (event === null || isNumber(event)
  ? be(state, { ...EMPTY, event, hold: v.hold, byHand: v.byHand }) : refuse('BAD_ARGS', { detail: 'event is a number or null' })), { required: ['event'] });
const join = kind(ON_DECK, (v, { event }, ctx, state) => {
  if (!isNumber(event)) return refuse('BAD_ARGS', { detail: 'event is 1 to 99' });
  if (v.event !== null) return wrong(`it goes in event ${v.event}`);
  return be(state, { ...v, event, ...(catapultProblem({ ...v, event }, ctx) ? { catapult: null, told: false } : {}) });
}, { required: ['event'] });

function check({ state, values: v }) {
  const problem = firstProblem(keysProblem(v, Object.keys(EMPTY)), numberOrNull('offAt', v.offAt), textOrNull('catapult', v.catapult));
  if (problem) return `launch ${problem}`;
  if (['event', 'order'].some(k => v[k] !== null && !isNumber(v[k]))) return 'launch event or order';
  if (['told', 'hold'].some(k => typeof v[k] !== 'boolean' || (v[k] && !ON_DECK.includes(state)))) return `launch told or hold in ${state}`;
  if (v.byHand !== null && v.byHand !== { NONE: 'OFF', LISTED: 'DOWN' }[state]) return `launch byHand ${v.byHand} in ${state}`;
  if (v.told && v.catapult === null) return 'launch told without a catapult';
  if (IN_THE_AIR.includes(state) && v.offAt === null) return `launch ${state} without offAt`;
  if (ON_DECK.includes(state) && v.offAt !== null) return `launch ${state} with offAt`;
  return state === 'NONE' && PLAN_KEYS.some(k => v[k] !== null) ? 'launch NONE with a plan' : null;
}

const by = (role) => Object.freeze({ by: 'shipRole', role });
const [HANDLER, PRIFLY, DEPARTURE, WORLD] = [by(ROLES.CV_HANDLER), by(ROLES.CV_PRIFLY), by(ROLES.CV_DEP), Object.freeze({ by: 'world' })];

module.exports = defineFact({
  name: 'launch',
  states: ['NONE', ...ON_DECK, ...IN_THE_AIR],
  initial: () => be('NONE', EMPTY),
  transitions: { list, delist, plan, hold, release, ready, down, tell, off, popeye, onTop, kilo, leave, nextLaunch, join },
  writers: { list: [HANDLER, WORLD], delist: HANDLER, plan: [HANDLER, WORLD], down: HANDLER, tell: [HANDLER, WORLD], hold: PRIFLY, release: PRIFLY, ready: PRIFLY,
    popeye: DEPARTURE, onTop: DEPARTURE, kilo: DEPARTURE, off: WORLD, leave: WORLD, nextLaunch: WORLD, join: WORLD },
  cites: { list: 'CV NATOPS 5.1, 7.1', delist: 'CV NATOPS 5.1, 7.1', plan: 'CV NATOPS 5.1, 7.1', down: 'CV NATOPS 5.1', tell: 'CV NATOPS 7.1',
    hold: 'local', release: 'local', ready: 'CNATRA P-816', popeye: 'CV NATOPS 5.13.3.6', onTop: 'CNATRA P-816', kilo: 'CNATRA P-816',
    off: 'CV NATOPS 5.13', leave: 'local', nextLaunch: 'local', join: 'local' },
  persist: { version: 1, check },
});
