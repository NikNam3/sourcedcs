'use strict';

// Who holds control of the flight (docs/wip/DES-STATE-MODEL.md §5.2 control, §6.4; H199, H205, H213;
// STATE-MODEL-PLAN-S1 Task 7; questions.md Q17, Q18). Control says only who holds it; who separates is `separation`'s.
//   take     NONE → HELD: a Position picks up a flight nobody holds (H213)
//   offer    HELD, no change: names the receiver and checks there is exactly one route to it (route-pick.js); the
//            engine opens the handoff request (5-4-5, H205), or for an outside agency agrees at once (H213)
//   agree    HELD → TRANSFER_AGREED: the accept (a grant) or an outside route; the trigger is then re-checked on every
//            change (control-triggers.js); an `FC X` offer's accept carries its `frequency { mode, at }` (H214, effect
//            row 26 sends it in the same item)
//   move    TRANSFER_AGREED → HELD by the receiving Position, or NONE released to an outside agency (its name kept)
// Values: holder, receiving ({ position } | { outside }), route, trigger, restrictions, released, altAtAgree, movedVia,
// outside.

const { defineFact, checkArgs } = require('../fact-kit.js');
const { refuse } = require('../refusal.js');
const { keysProblem, textOrNull, numberOrNull, firstProblem } = require('./values-check.js');
const { triggerProblem } = require('../control-triggers.js');
const { pickRoute, knownReceiver } = require('../route-pick.js');
const { PROJECT_NM } = require('../receivers.js');
const { subjectFlight, subjectTrack } = require('../read-subject.js');

const STATES = ['NONE', 'HELD', 'TRANSFER_AGREED'];
const KEYS = ['holder', 'receiving', 'route', 'trigger', 'restrictions', 'released', 'altAtAgree', 'movedVia', 'outside'];
const EMPTY = Object.freeze({ holder: null, receiving: null, route: null, trigger: null, restrictions: null, released: false,
  altAtAgree: null, movedVia: null, outside: null });

const isPlain = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const notFrom = (fact, state, kind) => (fact.state === state ? null : refuse('BAD_TRANSITION', { detail: `${kind} from ${fact.state}` }));

function optionsProblem(args) {
  if (args.trigger !== undefined && triggerProblem(args.trigger)) return refuse('BAD_ARGS', { detail: triggerProblem(args.trigger) });
  if (args.released !== undefined && typeof args.released !== 'boolean') return refuse('BAD_ARGS', { detail: 'released is not a boolean' });
  if (args.restrictions !== undefined && (typeof args.restrictions !== 'string' || !args.restrictions)) {
    return refuse('BAD_ARGS', { detail: 'restrictions is not text' });
  }
  return null;
}

function take(fact, args, ctx) {
  const bad = checkArgs(args, {}) ?? notFrom(fact, 'NONE', 'take');
  if (bad) return bad;
  if (!ctx.hat || !ctx.lookups.isPosition(ctx.hat)) return refuse('BAD_ARGS', { detail: 'a pickup is by a Position: no hat' });
  return { state: 'HELD', values: { ...EMPTY, holder: ctx.hat } };
}

function offer(fact, args, ctx) {
  const bad = checkArgs(args, { required: ['to'], optional: ['trigger', 'released', 'when'] })
    ?? notFrom(fact, 'HELD', 'offer') ?? optionsProblem(args);
  if (bad) return bad;
  const from = fact.values.holder;
  if (args.to === from) return refuse('BAD_ARGS', { detail: `${args.to} already holds control` });
  if (!knownReceiver(ctx.lookups, from, args.to)) return refuse('UNKNOWN_POSITION', { detail: String(args.to) });
  const picked = pickRoute({ from, to: args.to, when: args.when, flight: subjectFlight(ctx), world: ctx.world }, ctx);
  if (picked.refusal === 'NO_ROUTE' && args.when === undefined) return notNow(from, args.to, picked, ctx);
  return picked.refusal ? picked : { state: 'HELD', values: fact.values };
}

/** No route by the airspace yet, or another Position's comes first: that is said. Else `refused` as it is. */
function notNow(from, to, refused, ctx) {
  const next = ctx.lookups.noRouteWhy(from, ctx.subjectId, to);
  if (next === null) return refused;
  return next.to.includes(to) ? refuse('TOO_FAR_AHEAD', { detail: `${to} is ${next.nm} NM ahead, offered from ${PROJECT_NM} NM` })
    : refuse('OTHER_AIRSPACE_NEXT', { detail: `${next.to.join(' or ')}, ${next.nm} NM ahead` });
}

function receivingProblem(r, lookups) {
  if (!isPlain(r) || Object.keys(r).length !== 1) return refuse('BAD_ARGS', { detail: 'receiving is { position } or { outside }' });
  if (Object.hasOwn(r, 'position')) return lookups.isPosition(r.position) ? null : refuse('UNKNOWN_POSITION', { detail: String(r.position) });
  if (Object.hasOwn(r, 'outside')) return typeof r.outside === 'string' && r.outside ? null : refuse('BAD_ARGS', { detail: 'outside is not a name' });
  return refuse('BAD_ARGS', { detail: 'receiving is { position } or { outside }' });
}

/**
 * The frequency an `FC X` / `MON X` offer carries to its accept (H214): `{ mode, at }`, sent by the effect row 26 in
 * the accept's item. Not stored here: the frequency fact holds it once sent.
 */
function frequencyProblem(f, receiving) {
  if (f === undefined) return null;
  const shape = isPlain(f) && Object.keys(f).sort().join() === 'at,mode' && typeof f.mode === 'string' && f.mode
    && (f.at === null || isPlain(f.at));
  if (!shape) return refuse('BAD_ARGS', { detail: 'frequency is { mode, at }' });
  return receiving && receiving.position ? null : refuse('BAD_ARGS', { detail: 'a frequency goes with a Position receiving' });
}

function agree(fact, args, ctx) {
  const bad = checkArgs(args, { required: ['receiving', 'route', 'trigger'], optional: ['restrictions', 'altFt', 'released', 'frequency'] })
    ?? notFrom(fact, 'HELD', 'agree') ?? receivingProblem(args.receiving, ctx.lookups) ?? optionsProblem(args)
    ?? frequencyProblem(args.frequency, args.receiving)
    ?? (args.route !== null && !isPlain(args.route) ? refuse('BAD_ARGS', { detail: 'route is not a route' }) : null)
    ?? (args.altFt !== undefined && !Number.isFinite(args.altFt) ? refuse('BAD_ARGS', { detail: 'altFt is not a number' }) : null);
  if (bad) return bad;
  const trackAlt = subjectTrack(ctx)?.altFt;
  return { state: 'TRANSFER_AGREED', values: { ...fact.values, receiving: { ...args.receiving }, route: args.route,
    trigger: args.trigger, restrictions: args.restrictions ?? null, released: args.released ?? false,
    altAtAgree: args.altFt ?? (Number.isFinite(trackAlt) ? trackAlt : null) } };
}

function move(fact, args) {
  const bad = checkArgs(args, {}) ?? notFrom(fact, 'TRANSFER_AGREED', 'move');
  if (bad) return bad;
  const { receiving, route } = fact.values;
  if (receiving.position) return { state: 'HELD', values: { ...EMPTY, holder: receiving.position, movedVia: route } };
  return { state: 'NONE', values: { ...EMPTY, movedVia: route, outside: receiving.outside } };
}

/** The receiving side as stored: `{ position }` or `{ outside }`, a non-empty name. */
const receivingShape = (r) => isPlain(r) && Object.keys(r).length === 1
  && ['position', 'outside'].some(k => typeof r[k] === 'string' && r[k] !== '');

/** What each state carries (DES §5.9; final review 1 #6): HELD and TRANSFER_AGREED a holder, only the latter a receiver. */
function stateProblem(state, v) {
  if (state === 'NONE') return v.holder === null && v.receiving === null ? null : 'NONE with a holder or a receiver';
  if (v.holder === null) return `${state} without a holder`;
  if (state === 'HELD') return v.receiving === null ? null : 'HELD with a receiver';
  return receivingShape(v.receiving) ? null : 'TRANSFER_AGREED: receiving is not { position } or { outside }';
}

function valuesProblem(state, v) {
  return firstProblem(keysProblem(v, KEYS), textOrNull('holder', v.holder), textOrNull('restrictions', v.restrictions),
    textOrNull('outside', v.outside), numberOrNull('altAtAgree', v.altAtAgree), triggerProblem(v.trigger),
    typeof v.released === 'boolean' ? null : 'released is not a boolean',
    ...['receiving', 'route', 'movedVia'].map(k => (v[k] === null || isPlain(v[k]) ? null : `${k} is not an object or null`)))
    ?? stateProblem(state, v);
}

module.exports = defineFact({
  name: 'control',
  states: STATES,
  initial: ({ holder } = {}) => (holder ? { state: 'HELD', values: { ...EMPTY, holder } } : { state: 'NONE', values: { ...EMPTY } }),
  transitions: { take, offer, agree, move },
  writers: {
    take: { by: 'anyPosition' },
    offer: { by: 'controlHolder' },
    agree: { by: 'world' },
    move: { by: 'world' },
  },
  cites: {
    take: 'H213 (pickup)',
    offer: '5-4-5, H205',
    agree: '5-4-5, H205; outside: H213',
    move: '2-1-15 a 2, H213',
  },
  pilot: { take: 'NOTHING', offer: 'NOTHING', agree: 'NOTHING', move: 'NOTHING' },
  persist: { version: 1, check: ({ state, values }) => valuesProblem(state, values) },
});
