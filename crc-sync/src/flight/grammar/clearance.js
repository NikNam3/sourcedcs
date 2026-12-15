'use strict';

// The clearance fact's typed tokens (STATE-MODEL-PLAN-S1 Task 5; questions.md Q12 c):
//   CAF [REL|REL@hhmm|HFR] [V<hhmm>]          cleared as filed (TBL 2-3-11), the untowered release with it (4-3-4)
//   CLR <route…> [REL|REL@hhmm|HFR] [V<hhmm>]  cleared via a route (local); DCT and the route's own aerodromes are left
//                                              out (route-words.js)
//   A <ICAO> / F <FIX>                         clearance limit: an airport (also the destination) or a fix (TBL 2-3-11)
//   REL [V<hhmm>] / REL@hhmm [V<hhmm>]         the release owner's release, earliest time, void time (4-3-4 a, c, f)
//   V<hhmm>                                    a release with a void time (local)
//   HOLD <minutes>                             release held, expected delay (local; 4-3-4 b 2)
// Times are hhmm resolved against ctx.now (grammar/time.js); a void time typed with a release time is the first such
// instant after it (hhmmAfter). The transition refuses a void time already past (4-3-4 f).

const { refuse } = require('../refusal.js');
const { hhmmToMs, hhmmAfter } = require('./time.js');
const { grammarOf, noMoreThan } = require('./words.js');
const { routeWords, routeEnds } = require('./route-words.js');
const { isIcao } = require('../facts/clearance-args.js');

const RELEASE_WORD = /^(REL|HFR)(?:@(\d{4}))?$/;
const VOID_WORD = /^V(\d{4})$/;

function timeOf(hhmm, ctx) {
  const ms = hhmmToMs(hhmm, ctx.now);
  return ms === null ? refuse('BAD_ARGS', { detail: `not a time: ${hhmm}` }) : ms;
}

/** The void time `hhmm`: after the release time when there is one, else nearest now. */
function voidOf(hhmm, releaseAt, ctx) {
  if (releaseAt === undefined) return timeOf(hhmm, ctx);
  const ms = hhmmAfter(hhmm, releaseAt);
  return ms === null ? refuse('BAD_ARGS', { detail: `not a time: ${hhmm}` }) : ms;
}

/**
 * Take the trailing `[release] [void]` words off `words` (after the first `from`).
 * @returns {{ rest: string[], args: object } | { refusal }}
 */
function releaseTail(words, from, ctx) {
  const rest = words.slice(from);
  const args = {};
  const v = rest.length ? VOID_WORD.exec(rest[rest.length - 1]) : null;
  if (v) rest.pop();
  const r = rest.length ? RELEASE_WORD.exec(rest[rest.length - 1]) : null;
  if (r && !(r[1] === 'HFR' && r[2])) {
    if (r[2]) {
      const t = timeOf(r[2], ctx);
      if (typeof t !== 'number') return t;
      args.release = 'REL';
      args.releaseAt = t;
    } else args.release = r[1];
    rest.pop();
  }
  if (v) {
    const t = voidOf(v[1], args.releaseAt, ctx);
    if (typeof t !== 'number') return t;
    args.voidAt = t;
  }
  return { rest, args };
}

function caf(words, ctx) {
  const tail = releaseTail(words, 1, ctx);
  if (tail.refusal) return tail;
  if (tail.rest.length) return refuse('BAD_ARGS', { detail: `unexpected ${tail.rest[0]}` });
  return { kind: 'clear', args: { asFiled: true, ...tail.args } };
}

function clr(words, ctx) {
  const tail = releaseTail(words, 1, ctx);
  if (tail.refusal) return tail;
  const route = routeWords(tail.rest, routeEnds(ctx));
  if (!route.length) return refuse('BAD_ARGS', { detail: 'missing route' });
  return { kind: 'clear', args: { route, ...tail.args } };
}

function limitWord(words, ctx) {
  const extra = noMoreThan(words, 2);
  if (extra) return extra;
  const w = words[1];
  if (!w) return refuse('BAD_ARGS', { detail: `${words[0]} needs a ${words[0] === 'A' ? 'airport' : 'fix'}` });
  if (words[0] === 'A') return isIcao(w) ? { kind: 'limit', args: { limit: w, destination: w } } : refuse('BAD_ARGS', { detail: `${w} is not an airport` });
  return ctx.lookups.isFix(w) ? { kind: 'limit', args: { limit: w } } : refuse('UNKNOWN_FIX', { detail: w });
}

/** REL / REL@hhmm, then an optional V<hhmm>. */
function rel(words, ctx) {
  const extra = noMoreThan(words, 2);
  if (extra) return extra;
  const args = {};
  const at = RELEASE_WORD.exec(words[0])[2];
  if (at) {
    const t = timeOf(at, ctx);
    if (typeof t !== 'number') return t;
    args.at = t;
  }
  if (words[1]) {
    const v = VOID_WORD.exec(words[1]);
    if (!v) return refuse('BAD_ARGS', { detail: `unexpected ${words[1]}` });
    const t = voidOf(v[1], args.at, ctx);
    if (typeof t !== 'number') return t;
    args.voidAt = t;
  }
  return { kind: 'released', args };
}

function voidOnly(words, ctx) {
  const extra = noMoreThan(words, 1);
  if (extra) return extra;
  const t = timeOf(VOID_WORD.exec(words[0])[1], ctx);
  return typeof t === 'number' ? { kind: 'released', args: { voidAt: t } } : t;
}

function hold(words) {
  const extra = noMoreThan(words, 2);
  if (extra) return extra;
  if (!/^\d{1,3}$/.test(words[1] ?? '')) return refuse('BAD_ARGS', { detail: 'HOLD needs the expected delay in minutes' });
  return { kind: 'holdRelease', args: { expectedDelay: Number(words[1]) } };
}

module.exports = grammarOf('clearance', {
  '^CAF$': caf,
  '^CLR$': clr,
  '^(A|F)$': limitWord,
  '^REL$': rel,
  '^REL@\\d{4}$': rel,
  '^V\\d{4}$': voidOnly,
  '^HOLD$': hold,
});
