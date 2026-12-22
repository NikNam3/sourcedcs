'use strict';

// A change as the client sends it (docs/wip/AIRSPACE-PLAN.md "Shapes") to what is done: an op for the SOT, entries for the flight engine,
// or a refusal. Pure. A typed line goes to words.js and resolve.js; the fields of a row are here.
//   resolveChange(change, ctx) -> { send?: SOT op, enter?: { flightId, relationId?, kind, args }[] } | Refusal
// ctx: resolve.js's, and { transitionAltFt, flightNamed(callsign) -> flight id|null, entryOf(flightId, airspaceId) -> relation|null }.
// A row's callsigns (§3.4): on a cold row they are the booking's; on a hot one a flight with a record is let in or not, and only a
// callsign without one is the booking's, where it waits. A prohibited area's row has no booking (H307): its callsigns are only flights
// with a record, let in and out by its using Position.

const { readBlock } = require('./limits.js');
const { readAreaLine } = require('./words.js');
const { resolveWish, areaProblem, blockProblem, change, iso } = require('./resolve.js');
const { sameCallsign } = require('./callsigns.js');
const { isAlwaysHot, entryRule } = require('./kinds.js');
const { lettingInHat } = require('./authority.js');
const { agenciesOf } = require('../flight/airspace-reads.js');
const { no, isNo } = require('./refusal.js');

const isRunning = (b, { realNow }) => b.startMs <= realNow && realNow < b.endMs;
const textOf = (x) => (typeof x === 'string' ? x.trim().toUpperCase() : '');

/** A typed start or end: after now, and the start before the end. */
function timeEdit(b, text, field, { realNow, times }) {
  const ms = times.typed(textOf(text), b[`${field}Ms`]);
  const after = { ...b, [`${field}Ms`]: ms };
  if (ms === null || ms <= realNow || after.startMs >= after.endMs) return no('BAD_TIME', { detail: textOf(text) });
  return change(b.id, { [`${field}Utc`]: iso(ms) });
}

function blockEdit(b, text, { areas, transitionAltFt }) {
  const block = readBlock(textOf(text), transitionAltFt);
  return isNo(block) ? block : blockProblem(areas.get(b.airspaceId), block) ?? change(b.id, block);
}

/** Letting a flight into a hot block: its one permission there goes to this block. */
function letIn(flightId, b, { entryOf }) {
  const had = entryOf(flightId, b.airspaceId);
  if (had?.values.bookingId === b.id) return [];
  return [had ? { flightId, relationId: had.id, kind: 'regrant', args: { bookingId: b.id } }
    : { flightId, kind: 'grant', args: { airspace: b.airspaceId, bookingId: b.id } }];
}

function takeBack(flightId, b, { entryOf }) {
  const had = entryOf(flightId, b.airspaceId);
  return had?.values.bookingId === b.id ? [{ flightId, relationId: had.id, kind: 'end', args: { reason: 'TAKEN_BACK' } }] : [];
}

function callsignEdit(b, change_, ctx) {
  const [from, to] = [textOf(change_.from), textOf(change_.to)];
  if (!from && !to) return no('BAD_WORD', { detail: 'no callsign' });
  const flightOf = (callsign) => (callsign && isRunning(b, ctx) ? ctx.flightNamed(callsign) : null);
  const [leaving, coming] = [flightOf(from), flightOf(to)];
  const enter = [...(leaving ? takeBack(leaving, b, ctx) : []), ...(coming ? letIn(coming, b, ctx) : [])];

  const rest = enter.some(e => e.kind === 'end') ? b.callsigns : b.callsigns.filter(c => !sameCallsign(c, from));
  const waits = to && !coming;
  if (waits && rest.some(c => sameCallsign(c, to))) return no('BAD_WORD', { detail: to });
  const callsigns = waits ? insertAt(rest, b.callsigns.findIndex(c => sameCallsign(c, from)), to) : rest;
  const moved = callsigns.length !== b.callsigns.length || callsigns.some((c, i) => c !== b.callsigns[i]);
  return { ...(moved ? change(b.id, { callsigns }) : {}), ...(enter.length > 0 ? { enter } : {}) };
}

/** A callsign typed on a prohibited area's row: ENT for the flight it names, X ENT for the one it replaces. */
function entryEdit({ airspaceId, from, to }, ctx) {
  const area = ctx.areas.get(airspaceId);
  if (!area) return no('UNKNOWN_AIRSPACE', { detail: String(airspaceId) });
  if (!isAlwaysHot(area) || lettingInHat(area, ctx.hats) === null) return no('NOT_YOURS', { by: agenciesOf(entryRule(area), area) ?? [] });
  const [was, now] = [textOf(from), textOf(to)];
  if (!was && !now) return no('BAD_WORD', { detail: 'no callsign' });
  const coming = now ? ctx.flightNamed(now) : null;
  if (now && !coming) return no('NO_STRIP', { detail: now });
  const leaving = was ? ctx.flightNamed(was) : null;
  const had = (flightId) => (flightId ? ctx.entryOf(flightId, airspaceId) : null);
  const enter = [
    ...(leaving && leaving !== coming && had(leaving) ? [{ flightId: leaving, relationId: had(leaving).id, kind: 'end', args: { reason: 'TAKEN_BACK' } }] : []),
    ...(coming && !had(coming) ? [{ flightId: coming, kind: 'grant', args: { airspace: airspaceId, bookingId: null } }] : []),
  ];
  return enter.length > 0 ? { enter } : {};
}

/** A corrected callsign keeps its place; a new one goes last. */
const insertAt = (list, at, callsign) => (at < 0 ? [...list, callsign] : [...list.slice(0, at), callsign, ...list.slice(at)]);

const OF_BOOKING = Object.freeze({
  hot: (b, _, ctx) => (isRunning(b, ctx) ? no('ALREADY_HOT', { detail: b.airspaceId }) : change(b.id, { startUtc: iso(ctx.realNow) })),
  cold: (b, _, ctx) => (isRunning(b, ctx) ? change(b.id, { endUtc: iso(ctx.realNow) }) : no('AIRSPACE_COLD', { detail: `${b.airspaceId} is cold` })),
  block: (b, { text }, ctx) => blockEdit(b, text, ctx),
  start: (b, { text }, ctx) => timeEdit(b, text, 'start', ctx),
  end: (b, { text }, ctx) => timeEdit(b, text, 'end', ctx),
  callsign: callsignEdit,
});

/** A new row: what `<CODE> HOT [<block>] [COLD @<end>]` does, its fields typed one by one. */
function newRow({ airspaceId, block, end }, ctx) {
  const area = ctx.areas.get(airspaceId);
  if (!area) return no('UNKNOWN_AIRSPACE', { detail: String(airspaceId) });
  const typed = textOf(block) ? readBlock(textOf(block), ctx.transitionAltFt) : undefined;
  if (isNo(typed)) return typed;
  const untilMs = textOf(end) ? ctx.times.typed(textOf(end), ctx.realNow) : undefined;
  if (untilMs === null || untilMs <= ctx.realNow) return no('BAD_TIME', { detail: textOf(end) });
  return resolveWish({ area, hot: true, ...(typed ? { block: typed } : {}), ...(untilMs === undefined ? {} : { untilMs: ctx.times.toMission(untilMs) }) }, ctx);
}

/** See the head of this file. */
function resolveChange(asked, ctx) {
  if (ctx.areas.state() === 'NONE') return no('SOT_UNAVAILABLE');
  if (asked.kind === 'line') {
    const wish = readAreaLine(asked.text, { areas: ctx.areas, now: ctx.missionNow, transitionAltFt: ctx.transitionAltFt });
    return isNo(wish) ? wish : resolveWish(wish, ctx);
  }
  if (asked.kind === 'book') return newRow(asked, ctx);
  if (asked.kind === 'entry') return entryEdit(asked, ctx);
  const booking = ctx.areas.booking(asked.bookingId);
  if (!booking || booking.endMs <= ctx.realNow) return no('OVER');
  return areaProblem(ctx.areas.get(booking.airspaceId), ctx.hats) ?? OF_BOOKING[asked.kind](booking, asked, ctx);
}

/** The airspace a change is about, or null: changes of one run one after another. */
function airspaceIn(asked, areas) {
  if (asked.kind === 'line') return asked.text.trim().split(/\s+/)[0].toUpperCase() || null;
  return ['book', 'entry'].includes(asked.kind) ? asked.airspaceId : areas.booking(asked.bookingId)?.airspaceId ?? null;
}

module.exports = { resolveChange, airspaceIn };
