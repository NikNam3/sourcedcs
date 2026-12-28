'use strict';

// airPlan, a place fact of a ship: the windows in which jets launch and land (state page machine W; CV NATOPS 3.1, 6.5.1: the
// air plan; the rest `local`). One fact with a list, not a place for each window: a window is made and ended while the
// mission runs, a place comes from a file. Each window carries its own state:
//   PLANNED     may move by itself when an earlier one gets longer
//   LOCKED      a recovery within 20 minutes: it stands, Marshal's radial and every holding place hang on it
//   OPEN        the Air Boss may open the landing area and the catapults; `openedAt` since when
//   CLOSING     its time is over and somebody is still on the way down; nobody new starts
//   DONE        over · CANCELLED  taken out, or dropped by the world
// LATE is no state: the start has passed and it is not OPEN. Where a window goes is ship/windows.js's.
// `asap: true`: no start was asked for, so `startAt` is only when it was entered and it is never late; gone once it gets a start.
// `isNew: true`: BRIDGE just gave it a start and nobody has said yet whether the ship can be ready by then; the world does within seconds: `settle` with
// a start for the first one she can make, asked again of the route that follows from it, and without one when the start stands. What makes it late after that is news.
// `tankers`: how many recovery tankers one that lands gets, one where the ship has any (ship/tankers.js; ADR 0225).
// Kinds: BRIDGE `add { kind, startAt?, minutes?, event?, tankers? }` (no start: as soon as possible; no event: ship/events.js), `change { window, startAt?,
// minutes?, tankers? }`, `cancel { window, confirmed? }`; BRIDGE or PRIFLY `close { window, confirmed? }` (early): with jets waiting for it
// refused with their number, JETS_WAITING, until it is sent again `confirmed`; the world, by the clock and the ship's
// motion (ship/due.js), `lock`, `open`, `finish`, `done`, `drop`, each `{ window }`, and by her route `settle { window, startAt? }`
// (flight-runtime/ships/steering/).

const { defineFact, checkArgs } = require('../../fact-kit.js');
const { refuse, isRefusal } = require('../../refusal.js');
const { ROLES } = require('../../../facility/roles.js');
const { LIMITS, MINUTE_MS } = require('../../ship/limits.js');
const { KINDS, WINDOW_STATES, place, endOf, lands, isAhead, isRunning, isOver } = require('../../ship/windows.js');
const { holdsShip } = require('../../ship/reads.js');
const { waitingFor } = require('../../ship/waiting.js');
const { eventFor } = require('../../ship/events.js');

const ID = /^W[1-9][0-9]*$/;
const WINDOW_KEYS = ['event', 'id', 'kind', 'minutes', 'openedAt', 'startAt', 'state', 'tankers'];

const isTime = (x) => Number.isFinite(x);
const isMinutes = (x) => Number.isInteger(x) && x >= LIMITS.minutes.min && x <= LIMITS.minutes.max;
const isEvent = (x) => Number.isInteger(x) && x >= 1 && x <= 99;
const badArgs = (detail) => refuse('BAD_ARGS', { detail });

/** The usual number of tankers: one for a window that lands, where the ship has any. */
const usualTankers = (w, ctx) => (lands(w) ? Math.min(1, ctx.lookups.tankersMax(ctx.subjectId)) : 0);

/** Why a window of that kind cannot have so many tankers, or null. */
function tankersProblem(w, ctx) {
  const most = lands(w) ? ctx.lookups.tankersMax(ctx.subjectId) : 0;
  return Number.isInteger(w.tankers) && w.tankers >= 0 && w.tankers <= most ? null : badArgs(lands(w) ? `tankers are 0 to ${most}` : 'nobody lands in it: no tanker');
}

function valueProblem({ kind, startAt, minutes, event }) {
  if (kind !== undefined && !KINDS.includes(kind)) return badArgs(`kind is one of ${KINDS.join(', ')}`);
  if (startAt !== undefined && !isTime(startAt)) return badArgs('startAt is a time');
  if (minutes !== undefined && !isMinutes(minutes)) return badArgs(`minutes are ${LIMITS.minutes.min} to ${LIMITS.minutes.max}`);
  if (event !== undefined && !isEvent(event)) return badArgs('event is a number 1 to 99');
  return null;
}

/** The plan with `windows`, the oldest that are over left out. */
function planOf(values, windows) {
  const over = windows.filter(isOver);
  const gone = new Set(over.slice(0, Math.max(0, over.length - LIMITS.keptEnded)).map(w => w.id));
  return { state: 'IN_FORCE', values: { ...values, windows: windows.filter(w => !gone.has(w.id)) } };
}

/** The plan with `w` in its place, or WINDOW_NO_ROOM. */
function placed(fact, w, now, opts) {
  const windows = place(fact.values.windows, w, now, opts);
  return windows ? planOf(fact.values, windows) : refuse('WINDOW_NO_ROOM', { detail: `${w.id} reaches into the next window, which no longer moves` });
}

const swapped = (fact, w) => planOf(fact.values, fact.values.windows.map(o => (o.id === w.id ? w : o)));

/** The window the args name, or a refusal: BAD_ARGS for none, WINDOW_OVER for one that is over. */
function named(fact, args) {
  const w = fact.values.windows.find(o => o.id === args.window);
  if (!w) return badArgs(`no window ${args.window}`);
  return isOver(w) ? refuse('WINDOW_OVER', { detail: `${w.id} is ${w.state}` }) : w;
}

function add(fact, args, ctx) {
  const bad = checkArgs(args, { required: ['kind'], optional: ['startAt', 'minutes', 'event', 'tankers'] }) ?? valueProblem(args);
  if (bad) return bad;
  const w = { id: `W${fact.values.next}`, kind: args.kind, event: args.event ?? eventFor(fact.values.windows, { kind: args.kind, startAt: args.startAt ?? ctx.now }), startAt: args.startAt ?? ctx.now,
    minutes: args.minutes ?? LIMITS.usualMinutes[args.kind], openedAt: null, state: 'PLANNED', tankers: args.tankers ?? usualTankers(args, ctx), ...(args.startAt === undefined ? { asap: true } : { isNew: true }) };
  return tankersProblem(w, ctx) ?? placed({ ...fact, values: { ...fact.values, next: fact.values.next + 1 } }, w, ctx.now);
}

function change(fact, args, ctx) {
  const bad = checkArgs(args, { required: ['window'], optional: ['startAt', 'minutes', 'tankers'] }) ?? valueProblem(args);
  if (bad) return bad;
  if (['startAt', 'minutes', 'tankers'].every(k => args[k] === undefined)) return badArgs('startAt, minutes or tankers');
  const w = named(fact, args);
  if (isRefusal(w)) return w;
  if (isRunning(w) && args.startAt !== undefined) return badArgs(`${w.id} is ${w.state}: only its minutes change`);
  if (w.state === 'CLOSING') return refuse('BAD_TRANSITION', { detail: `${w.id} is CLOSING` });
  const { asap, ...timed } = w;
  const next = { ...(args.startAt === undefined ? w : { ...timed, isNew: true }), startAt: args.startAt ?? w.startAt, minutes: args.minutes ?? w.minutes, tankers: args.tankers ?? w.tankers };
  const no = tankersProblem(next, ctx);
  if (no) return no;
  if (args.startAt === undefined && args.minutes === undefined) return swapped(fact, next);
  const isFarAgain = next.state === 'LOCKED' && next.startAt - ctx.now > LIMITS.lockMin * MINUTE_MS;
  return placed(fact, isFarAgain ? { ...next, state: 'PLANNED' } : next, ctx.now);
}

/** A kind that takes one window from one of `from` on. */
const step = (from, next, optional = []) => (fact, args, ctx) => {
  const bad = checkArgs(args, { required: ['window'], optional });
  if (bad) return bad;
  const w = named(fact, args);
  if (isRefusal(w)) return w;
  return from(w) ? next(fact, w, ctx, args) : refuse('BAD_TRANSITION', { detail: `${w.id} is ${w.state}` });
};
const to = (state) => (fact, w) => swapped(fact, { ...w, state });
const isOpen = (w) => w.state === 'OPEN';

/** A step a controller takes on a window jets may be waiting for: it says so once more. */
const asked = (from, next) => step(from, (fact, w, ctx, { confirmed }) => {
  if (![undefined, true].includes(confirmed)) return badArgs('confirmed is true');
  const waiting = confirmed ? 0 : waitingFor(ctx.world, ctx.subjectId, w).length;
  return waiting > 0 ? refuse('JETS_WAITING', { waiting, detail: `${waiting} waiting` }) : next(fact, w, ctx);
}, ['confirmed']);

const cancel = asked(isAhead, to('CANCELLED'));
const drop = step(() => true, to('CANCELLED'));
const lock = step((w) => w.state === 'PLANNED' && lands(w), to('LOCKED'));
const open = step(isAhead, (fact, w, ctx) => (fact.values.windows.some(isRunning)
  ? refuse('BAD_TRANSITION', { detail: 'another window is still running' })
  : placed(fact, { ...w, state: 'OPEN', openedAt: ctx.now }, ctx.now, { pushesLocked: true })));
/** Her route is made: the start stands, or the window goes to the first one she can be ready for and is still new. */
function settle(fact, args, ctx) {
  const bad = checkArgs(args, { required: ['window'], optional: ['startAt'] }) ?? valueProblem(args);
  if (bad) return bad;
  const w = named(fact, args);
  if (isRefusal(w)) return w;
  if (!w.isNew) return refuse('BAD_TRANSITION', { detail: `${w.id} is settled` });
  const { isNew, ...known } = w;
  return args.startAt === undefined || !isAhead(w) ? swapped(fact, known) : placed(fact, { ...w, startAt: args.startAt }, ctx.now);
}
const finish = step(isOpen, to('CLOSING'));
const done = step(isRunning, to('DONE'));
const close = asked(isOpen, (fact, w, ctx) => to(holdsShip(ctx.world, ctx.subjectId).length ? 'CLOSING' : 'DONE')(fact, w));

const MARKS = ['asap', 'isNew']; // there only while they are true

function windowProblem(w, next) {
  if (w === null || typeof w !== 'object' || MARKS.some(k => Object.hasOwn(w, k) && w[k] !== true) || Object.keys(w).filter(k => !MARKS.includes(k)).sort().join() !== WINDOW_KEYS.join()) return `a window carries exactly { ${WINDOW_KEYS.join(', ')} }, and asap: true or nothing`;
  if (!ID.test(w.id) || Number(w.id.slice(1)) >= next) return `window id ${w.id}`;
  if (!KINDS.includes(w.kind) || !WINDOW_STATES.includes(w.state)) return `${w.id}: ${w.kind} ${w.state}`;
  if (w.event !== null && !isEvent(w.event)) return `${w.id}: event ${w.event}`;
  if (!isTime(w.startAt) || !isMinutes(w.minutes)) return `${w.id}: startAt or minutes`;
  if (!Number.isInteger(w.tankers) || w.tankers < 0 || (w.tankers > 0 && !lands(w))) return `${w.id}: tankers ${w.tankers}`;
  if (w.openedAt !== null && !isTime(w.openedAt)) return `${w.id}: openedAt`;
  if (isAhead(w) && w.openedAt !== null) return `${w.id}: ${w.state} and opened`;
  return isRunning(w) && w.openedAt === null ? `${w.id}: ${w.state} and never opened` : null;
}

function check({ values }) {
  if (Object.keys(values).sort().join() !== 'next,windows') return 'airPlan carries exactly { next, windows }';
  const { next, windows } = values;
  if (!Number.isInteger(next) || next < 1 || !Array.isArray(windows)) return 'airPlan: next or windows';
  for (const w of windows) { const p = windowProblem(w, next); if (p) return `airPlan ${p}`; }
  if (new Set(windows.map(w => w.id)).size !== windows.length) return 'airPlan: a window twice';
  if (windows.filter(isRunning).length > 1) return 'airPlan: two windows run at once';
  const ahead = windows.filter(isAhead);
  return ahead.some((w, i) => i > 0 && w.startAt < endOf(ahead[i - 1])) ? 'airPlan: two windows overlap' : null;
}

const BRIDGE = Object.freeze({ by: 'shipRole', role: ROLES.CV_BRIDGE });
const WORLD = Object.freeze({ by: 'world' });
const PLAN = 'CV NATOPS 3.1, 6.5.1';

module.exports = defineFact({
  name: 'airPlan',
  placeKinds: ['ship'],
  states: ['IN_FORCE'],
  initial: () => ({ state: 'IN_FORCE', values: { next: 1, windows: [] } }),
  transitions: { add, change, cancel, close, lock, open, finish, done, drop, settle },
  writers: { add: BRIDGE, change: BRIDGE, cancel: BRIDGE, close: [BRIDGE, { by: 'shipRole', role: ROLES.CV_PRIFLY }],
    lock: WORLD, open: WORLD, finish: WORLD, done: WORLD, drop: WORLD, settle: WORLD },
  cites: { add: PLAN, change: PLAN, cancel: PLAN, close: PLAN, lock: 'local', open: 'local', finish: 'local', done: 'local', drop: 'local', settle: 'local' },
  persist: { version: 1, check },
});
