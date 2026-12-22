'use strict';

// What a wish is to the SOT (docs/wip/DES-AIRSPACE.md §3.5): the one booking it means, or a new one. Pure; nothing is chosen for
// the controller, more than one it could mean is CHOOSE.
//   resolveWish(wish, ctx) -> { send: SOT op } | Refusal
// ctx: { areas, hats, theater, missionNow, realNow, times } (times.js). Instants here are real ms.

const { clashOf } = require('./hot.js');
const { bandFt, bandsMeet, bandText } = require('./limits.js');
const { isBookable } = require('./kinds.js');
const { changers, mayChange } = require('./authority.js');
const { blockWord } = require('./words.js');
const { no } = require('./refusal.js');

const HOUR = 3600_000;
/** HOT takes the next booking only when it starts this soon; a later one stays where it is (Review Focus 1). */
const HOT_REACH_MS = 2 * HOUR;
/** An unbooked block given no end. */
const UNBOOKED_MS = HOUR;
const WHOLE = Object.freeze({ floor: null, ceiling: null });

const iso = (ms) => new Date(ms).toISOString();
const change = (id, fields) => ({ send: { op: 'change', id, ...fields } });
const sameBlock = (a, b) => { const [p, q] = [bandFt(a), bandFt(b)]; return p.lo === q.lo && p.hi === q.hi; };

/** Why these hats may not change `area`, or null. */
function areaProblem(area, hats) {
  if (!isBookable(area)) return no('NOT_BOOKABLE', { detail: area.airspaceId });
  return mayChange(area, hats) ? null : no('NOT_YOURS', { by: changers(area) });
}

/** BAD_BLOCK when `block` is not inside the area's limits, or null. */
function blockProblem(area, block) {
  const [own, limits] = [bandFt(block), bandFt(area)];
  return own.lo >= limits.lo && own.hi <= limits.hi ? null : no('BAD_BLOCK', { detail: `${area.airspaceId} is ${bandText(area)}` });
}

/** A new booking from now; with no end given, for an hour or until the next one in its way. */
function bookNow(area, block, untilMs, { areas, theater, realNow }) {
  const wanted = { startMs: realNow, endMs: untilMs ?? realNow + UNBOOKED_MS, ...(block ?? { floor: area.floor, ceiling: area.ceiling }) };
  const next = untilMs === undefined ? clashOf(areas.coming(area.airspaceId), wanted) : null;
  return { send: { op: 'book', booking: { airspaceRef: { theater, airspaceId: area.airspaceId }, startUtc: iso(realNow),
    endUtc: iso(next ? next.startMs : wanted.endMs), ...(block ?? WHOLE), callsigns: [] } } };
}

function makeHot({ area, block, untilMs }, ctx) {
  const id = area.airspaceId;
  const fits = (b) => !block || sameBlock(b, block);
  const next = ctx.areas.coming(id).find(b => b.startMs - ctx.realNow <= HOT_REACH_MS && fits(b));
  const isHot = ctx.areas.running(id).some(fits);
  if (isHot && (block || !next)) return no('ALREADY_HOT', { detail: id });
  return next ? change(next.id, { startUtc: iso(ctx.realNow), ...(untilMs === undefined ? {} : { endUtc: iso(untilMs) }) }) : bookNow(area, block, untilMs, ctx);
}

function makeCold({ area, block, untilMs }, ctx) {
  const id = area.airspaceId;
  const fits = (b) => !block || sameBlock(b, block);
  const hot = ctx.areas.running(id).filter(fits);
  const meant = hot.length > 0 || untilMs === undefined ? hot : ctx.areas.coming(id).filter(fits).slice(0, 1);
  if (meant.length === 0) return no('AIRSPACE_COLD', { detail: `${[id, block && blockWord(block)].filter(Boolean).join(' ')} is cold` });
  if (meant.length > 1) {
    const time = untilMs === undefined ? '' : ` @${ctx.times.hhmm(untilMs)}`;
    return no('CHOOSE', { candidates: meant.map(b => `${id} COLD ${blockWord(b)}${time}`).sort() });
  }
  if (untilMs !== undefined && untilMs <= meant[0].startMs) return no('BAD_TIME', { detail: ctx.times.hhmm(untilMs) });
  return change(meant[0].id, { endUtc: iso(untilMs ?? ctx.realNow) });
}

/** The block of the running booking, else of the next one; of several running, the one it meets. */
function makeBlock({ area, block }, { areas }) {
  const id = area.airspaceId;
  const hot = areas.running(id);
  const meant = hot.length > 1 ? hot.filter(b => bandsMeet(b, block)) : [...hot, ...areas.coming(id)].slice(0, 1);
  if (hot.length > 1 && meant.length !== 1) return no('CHOOSE', { candidates: [] });
  return meant.length === 0 ? no('AIRSPACE_COLD', { detail: `${id} is cold` }) : change(meant[0].id, block);
}

/** See the head of this file. `wish.untilMs` is mission time (words.js). */
function resolveWish(wish, ctx) {
  const { area, block } = wish;
  const bad = areaProblem(area, ctx.hats) ?? (block ? blockProblem(area, block) : null);
  if (bad) return bad;
  const real = wish.untilMs === undefined ? wish : { ...wish, untilMs: ctx.times.toReal(wish.untilMs) };
  if (wish.hot) return makeHot(real, ctx);
  return wish.cold ? makeCold(real, ctx) : makeBlock(real, ctx);
}

module.exports = { resolveWish, areaProblem, blockProblem, change, iso };
