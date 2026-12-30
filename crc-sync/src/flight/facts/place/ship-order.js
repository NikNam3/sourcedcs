'use strict';

// shipOrder, a place fact of a ship: who steers her, and how her escorts stand (state page machines H and F; design §5, 8a). What she
// and they really do is measured (ADR 0223) and stands nowhere here; the way she is planned is no order of anybody's (ADR 0224).
//   TRACK_CONTROL   the planner follows her windows · MANUAL   a course and a speed stand: BRIDGE's (`why` HAND), or the ones she had when the
//                   planner found no way (NO_WAY) or a jet held her at the edge of her sea (EDGE)
// values { courseDeg, kt, why, formation, stations, guard }: true degrees and knots, null under TRACK_CONTROL; the formation's name (null
// once a ship was moved by itself) and every station, both null for the usual formation; the escort that is plane guard, or null
// Kinds: BRIDGE `take { courseDeg?, kt?, confirmed? }`: what is not said is what stands, or what she does now. With the deck open or a
// jet on its way down it is refused, DECK_IN_USE, until sent again `confirmed`. `release`, `form { name }`, `stations { stations }` (some or all),
// `guard { escort }`, null for none. The world (ships/steering/helm.js) `lose { why, courseDeg, kt }`, `resume`.

const { defineFact, checkArgs } = require('../../fact-kit.js');
const { refuse } = require('../../refusal.js');
const { ROLES } = require('../../../facility/roles.js');
const { LIMITS } = require('../../ship/limits.js');
const { NAME, stationProblem, formationsOf, orderedStations } = require('../../ship/formations.js');
const { deckIsOpen, holdsShip } = require('../../ship/reads.js');
const { keysProblem, firstProblem } = require('../values-check.js');

const WHYS = Object.freeze(['HAND', 'NO_WAY', 'EDGE']);
const FOUND = WHYS.filter(w => w !== 'HAND');
const { min: SLOWEST, max: FASTEST } = LIMITS.handKt;
const badArgs = (detail) => refuse('BAD_ARGS', { detail });
const wrong = (detail) => refuse('BAD_TRANSITION', { detail });

const isCourse = (x) => Number.isFinite(x) && x >= 0 && x <= 360;
const isSpeed = (x) => Number.isFinite(x) && x >= SLOWEST && x <= FASTEST;
const slowestUp = (kt) => Math.min(FASTEST, Math.max(SLOWEST, kt));
const compass = (deg) => ((deg % 360) + 360) % 360;
const keep = (fact, values) => ({ state: fact.state, values: { ...fact.values, ...values } });
const byHand = (fact, courseDeg, kt, why) => ({ state: 'MANUAL', values: { ...fact.values, courseDeg: compass(courseDeg), kt, why } });
const planned = (fact) => ({ state: 'TRACK_CONTROL', values: { ...fact.values, courseDeg: null, kt: null, why: null } });

/** `next(fact, args, ctx, steering)` for a ship somebody steers; any other is refused. */
const steered = (required, optional, next) => (fact, args, ctx) => {
  const bad = checkArgs(args, { required, optional });
  if (bad) return bad;
  const steering = ctx.lookups.steeringOf(ctx.subjectId);
  return steering ? next(fact, args, ctx, steering) : refuse('SHIP_NOT_STEERED', { detail: ctx.subjectId });
};

const take = steered([], ['courseDeg', 'kt', 'confirmed'], (fact, { courseDeg, kt, confirmed }, ctx) => {
  if (courseDeg === undefined && kt === undefined) return badArgs('a course, a speed or both');
  if (courseDeg !== undefined && !isCourse(courseDeg)) return badArgs('a course is 001 to 360');
  if (kt !== undefined && !isSpeed(kt)) return badArgs(`${SLOWEST} to ${FASTEST} knots`);
  if (![undefined, true].includes(confirmed)) return badArgs('confirmed is true');
  const now = fact.state === 'MANUAL' ? fact.values : ctx.lookups.shipPosition(ctx.subjectId);
  if (!now && (courseDeg === undefined || kt === undefined)) return badArgs('what she does now is not known: course and speed');
  const jets = holdsShip(ctx.world, ctx.subjectId).length;
  if (!confirmed && (jets > 0 || deckIsOpen(ctx.world, ctx.subjectId, ctx.lookups))) return refuse('DECK_IN_USE', { detail: jets > 0 ? `${jets} on approach` : 'the deck is open' });
  return byHand(fact, courseDeg ?? now.courseDeg, kt ?? slowestUp(now.kt), 'HAND');
});

const release = steered([], [], (fact) => (fact.state === 'MANUAL' ? planned(fact) : wrong('the planner steers')));
const lose = steered(['why', 'courseDeg', 'kt'], [], (fact, { why, courseDeg, kt }) => {
  if (!FOUND.includes(why) || !isCourse(courseDeg) || !Number.isFinite(kt)) return badArgs(`why is ${FOUND.join(' or ')}, with a course and a speed`);
  return fact.state === 'TRACK_CONTROL' ? byHand(fact, courseDeg, slowestUp(kt), why) : wrong('she is steered by hand');
});

const form = steered(['name'], [], (fact, { name }, ctx, steering) => {
  const all = formationsOf(ctx.world, ctx.subjectId, steering);
  if (!Object.hasOwn(all, name)) return badArgs(`no formation ${name}`);
  return keep(fact, { formation: name, stations: structuredClone(all[name]) });
});

const stations = steered(['stations'], [], (fact, args, ctx, steering) => {
  const given = args.stations;
  if (given === null || typeof given !== 'object' || Array.isArray(given) || !Object.keys(given).length) return badArgs('stations by escort');
  const stranger = Object.keys(given).find(id => !Object.hasOwn(steering.escorts, id));
  if (stranger) return badArgs(`no escort ${stranger}`);
  const ordered = orderedStations(ctx.world, ctx.subjectId, steering);
  const guard = Object.hasOwn(given, ordered.guard ?? '') ? null : ordered.guard; // a guard that gets a station guards no more
  const next = { ...ordered.stations, ...structuredClone(given) };
  const problem = stationProblem(next, guard);
  return problem ? refuse('STATION_TOO_NEAR', { detail: problem }) : keep(fact, { formation: null, stations: next, guard });
});

/** At the start of a mission: who takes which station of the usual formation, by where they are (ships/steering/nearest.js). Only while nobody ordered any. */
const settle = steered(['formation', 'stations'], [], (fact, { formation, stations }) => {
  if (fact.values.stations !== null) return wrong('the stations are ordered');
  const problem = stationProblem(stations, fact.values.guard);
  return problem ? refuse('STATION_TOO_NEAR', { detail: problem }) : keep(fact, { formation, stations: structuredClone(stations) });
});

const guard = steered(['escort'], [], (fact, { escort }, ctx, steering) => {
  if (escort !== null && !Object.hasOwn(steering.escorts, escort)) return badArgs(`no escort ${escort}`);
  if (fact.values.guard === escort) return wrong(escort ? `${escort} is plane guard` : 'no ship is plane guard');
  const problem = stationProblem(orderedStations(ctx.world, ctx.subjectId, steering).stations, escort); // the old guard goes back to its own
  return problem ? refuse('STATION_TOO_NEAR', { detail: problem }) : keep(fact, { guard: escort });
});

function check({ state, values: v }) {
  const odd = keysProblem(v, ['courseDeg', 'kt', 'why', 'formation', 'stations', 'guard']);
  if (odd) return `shipOrder ${odd}`;
  const isHand = state === 'MANUAL';
  return firstProblem(isHand ? (isCourse(v.courseDeg) && isSpeed(v.kt) && WHYS.includes(v.why) ? null : 'shipOrder MANUAL without its course, speed or why')
    : [v.courseDeg, v.kt, v.why].some(x => x !== null) && 'shipOrder TRACK_CONTROL with an order by hand',
  v.formation === null || (NAME.test(v.formation) && v.stations !== null) ? null : 'shipOrder formation',
  v.guard === null || NAME.test(v.guard) ? null : 'shipOrder guard',
  v.stations === null ? null : typeof v.stations === 'object' && !Array.isArray(v.stations) ? stationProblem(v.stations, v.guard) : 'shipOrder stations');
}

const BRIDGE = Object.freeze({ by: 'shipRole', role: ROLES.CV_BRIDGE });
const WORLD = Object.freeze({ by: 'world' });

module.exports = defineFact({
  name: 'shipOrder',
  placeKinds: ['ship'],
  states: ['TRACK_CONTROL', 'MANUAL'],
  initial: () => ({ state: 'TRACK_CONTROL', values: { courseDeg: null, kt: null, why: null, formation: null, stations: null, guard: null } }),
  transitions: { take, release, form, stations, settle, guard, lose, resume: release },
  writers: { take: BRIDGE, release: BRIDGE, form: BRIDGE, stations: BRIDGE, guard: BRIDGE, settle: WORLD, lose: WORLD, resume: WORLD },
  cites: { take: 'CV NATOPS 7.1', release: 'local', form: 'local', stations: 'local', settle: 'local', guard: 'local', lose: 'local', resume: 'local' },
  persist: { version: 1, check },
});
