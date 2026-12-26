'use strict';

// airspaceEntry (docs/wip/DES-AIRSPACE.md §3.3, §3.4; H294-H297): this flight may enter this airspace. The only record of it,
// whatever the airspace: a hot block (9-3-1), a prohibited area (14 CFR 73.83), an IR route (9-2-6 "cleared into IR"), Class B
// for a VFR flight (7-9-2). It says nothing about where the flight is or whether it was cleared to go there.
//   GRANTED   `grant { airspace, bookingId, level? }`: `bookingId` the hot block, null where an airspace has none;
//             `regrant { bookingId, level? }`: another block of it, the one before kept in `earlier`, or a new altitude
//             `enter` (the world): it was seen inside, so leaving a place without bookings ends it
//   ENDED     `end { reason }`: TAKEN_BACK by a controller; OVER (its booking), LEFT, FLIGHT_ENDED by the world
// `level` is the altitude said with it: the block is checked here, the assigning is effect row 34's.
// One per flight and airspace (relation-kit.js). Ended ones stay: what a booking gave once is not given again (§3.4).

const { defineRelation } = require('../relation-kit.js');
const { checkArgs } = require('../fact-kit.js');
const { refuse } = require('../refusal.js');
const { subjectFact } = require('../read-subject.js');
const { fits, cold, entryProblem, airspaceOf } = require('../airspace-reads.js');
const { flight, airspace } = require('./parties.js');

const REASONS = Object.freeze({ controller: ['TAKEN_BACK'], world: ['OVER', 'LEFT', 'FLIGHT_ENDED'], effect: ['FLIGHT_ENDED'] });
const ALL_REASONS = Object.freeze([...new Set(Object.values(REASONS).flat())]);
const GIVERS = Object.freeze(['CONTROLLER', 'BOOKING']);
const VALUES = Object.freeze(['bookingId', 'earlier', 'by', 'entered']);

/** Why the flight may not be given `bookingId` of airspace `id` at `level`, or null. */
function problem(id, { bookingId, level }, ctx) {
  const area = ctx.lookups.airspace(id);
  if (!area) return refuse('UNKNOWN_AIRSPACE', { detail: String(id) });
  const none = entryProblem(area, subjectFact(ctx, 'rules')?.state);
  if (none) return none;
  if (area.rule !== 'BLOCK') return bookingId === null ? null : refuse('BAD_ARGS', { detail: `${id} has no bookings` });
  const block = area.hot.find(h => h.bookingId === bookingId);
  return block && (level === undefined || fits(level, block)) ? null : cold(area);
}

const giver = (ctx) => (ctx.source === 'controller' ? 'CONTROLLER' : 'BOOKING');

function grant(args, ctx) {
  const no = checkArgs(args, { required: ['airspace', 'bookingId'], optional: ['level'] }) ?? problem(args.airspace, args, ctx);
  if (no) return no;
  return { state: 'GRANTED', values: { bookingId: args.bookingId, earlier: [], by: giver(ctx), entered: false },
    parties: [flight('flight', ctx.subjectId), airspace('airspace', args.airspace)] };
}

const ended = (kind) => refuse('BAD_TRANSITION', { detail: `${kind} from ENDED` });

function regrant(relation, args, ctx) {
  const no = checkArgs(args, { required: ['bookingId'], optional: ['level'] });
  if (no) return no;
  if (relation.state !== 'GRANTED') return ended('regrant');
  const had = relation.values.bookingId;
  if (args.bookingId === had && args.level === undefined) return refuse('BAD_TRANSITION', { detail: 'it may enter already' });
  const bad = problem(airspaceOf(relation), args, ctx);
  if (bad) return bad;
  const earlier = args.bookingId === had ? relation.values.earlier : [...relation.values.earlier.filter(b => b !== args.bookingId), had];
  return { state: 'GRANTED', values: { ...relation.values, bookingId: args.bookingId, earlier, by: giver(ctx) } };
}

function enter(relation, args) {
  const no = checkArgs(args, {});
  if (no) return no;
  if (relation.state !== 'GRANTED' || relation.values.entered) return refuse('BAD_TRANSITION', { detail: 'it was inside already' });
  return { state: 'GRANTED', values: { ...relation.values, entered: true } };
}

function end(relation, args, ctx) {
  const no = checkArgs(args, { required: ['reason'] });
  if (no) return no;
  if (!REASONS[ctx.source]?.includes(args.reason)) return refuse('BAD_ARGS', { detail: `unknown reason ${args.reason}` });
  if (relation.state !== 'GRANTED') return ended('end');
  return { state: 'ENDED', values: { ...relation.values, reason: args.reason } };
}

const isId = (x) => typeof x === 'string' && x.length > 0;

function check({ state, values, parties }) {
  const { reason, ...kept } = values;
  if (Object.keys(kept).length !== VALUES.length || !VALUES.every(k => Object.hasOwn(kept, k))) return `values are ${VALUES.join(', ')}`;
  if (kept.bookingId !== null && !isId(kept.bookingId)) return 'bookingId';
  if (!Array.isArray(kept.earlier) || !kept.earlier.every(isId)) return 'earlier is a list of booking ids';
  if (!GIVERS.includes(kept.by)) return `unknown giver ${kept.by}`;
  if (typeof kept.entered !== 'boolean') return 'entered is not a boolean';
  if (state === 'ENDED' ? !ALL_REASONS.includes(reason) : reason !== undefined) return 'an ended permission, and only that, has a reason';
  return parties.some(p => isId(p.airspaceId)) ? null : 'a permission names its airspace';
}

const MAY = Object.freeze([{ by: 'areaAgency' }, { by: 'world' }]);

module.exports = defineRelation({
  kind: 'airspaceEntry',
  states: ['GRANTED', 'ENDED'],
  creates: 'grant',
  initial: grant,
  transitions: { regrant, enter, end },
  writers: { grant: MAY, regrant: MAY, enter: { by: 'world' }, end: MAY },
  cites: {
    grant: '9-3-1 b; 7-9-2; 9-2-6; 14 CFR 73.13, 73.15 (c), 73.17, 73.83',
    regrant: '9-3-1 b; local (one permission per airspace)',
    enter: 'local (DES-AIRSPACE §3.3)',
    end: '9-3-1; 14 CFR 73.15; local (DES-AIRSPACE §3.3)',
  },
  // a permission, not an instruction: 9-3-1 and 9-3-4 have no words to a pilot for it. No simulated flight flies an IR route
  pilot: {
    grant: ({ airspace }, { lookups }) => (lookups.airspace(airspace)?.rule === 'IR' ? 'CANNOT' : 'NOTHING'),
    regrant: 'NOTHING', enter: 'NOTHING', end: 'NOTHING',
  },
  persist: { version: 1, check },
  onFlightEnded: (relation) => (relation.state === 'GRANTED' ? { kind: 'end', args: { reason: 'FLIGHT_ENDED' } } : null),
});
