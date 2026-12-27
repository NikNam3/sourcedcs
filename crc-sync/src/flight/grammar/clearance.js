'use strict';

// The clearance fact's typed tokens (STATE-MODEL-PLAN-S1 Task 5; questions.md Q12 c):
//   C [REL [@hhmm] [VOID hhmm]|HFR <n>M]           cleared as filed (TBL 2-3-11), the untowered release with it (4-3-4
//                                                  a, c, f), or the hold with its expected delay (4-3-4 b 2; ADR 0191 §4)
//   C VIA <route…> [REL …|HFR <n>M]                cleared via a route (local); DCT and the route's own aerodromes are
//                                                  left out (route-words.js)
//   C <ICAO> / C <FIX>                             clearance limit: an airport (also the destination) or a fix (TBL
//                                                  2-3-11 A, F); a name the map knows as a fix and not as an airport is the fix. On a flight
//                                                  with no clearance yet it is the clearance itself, as filed to that limit
//   C <LIMIT> [VIA <route…>] [REL …|HFR <n>M]      cleared to a limit, via a route or as filed (4-2-1 a, b: "cleared
//                                                  to (limit) via (route)"), in one entry
//   REL [@hhmm] [VOID hhmm]                        the release owner's release, earliest time, void time (4-3-4 a, c, f)
//   VOID hhmm                                      a release with a void time (local)
//   HFR <n>M                                       release held, expected delay in minutes (local; 4-3-4 b 2)
// Times are hhmm resolved against ctx.now (grammar/time.js); a void time typed with a release time is the first such
// instant after it (hhmmAfter). The transition refuses a void time already past (4-3-4 f).

const { refuse, isRefusal } = require('../refusal.js');
const { hhmmToMs, hhmmAfter } = require('./time.js');
const { grammarOf, noMoreThan } = require('./words.js');
const { typedRoute } = require('./route-words.js');
const { isIcao } = require('../facts/clearance-args.js');
const { subjectFact } = require('../read-subject.js');

const bad = (detail) => refuse('BAD_ARGS', { detail });

function timeOf(hhmm, ctx) {
  const ms = hhmmToMs(hhmm, ctx.now);
  return ms === null ? bad(`not a time: ${hhmm}`) : ms;
}

/** The void time `hhmm`: after the release time when there is one, else nearest now. */
function voidOf(hhmm, releaseAt, ctx) {
  if (releaseAt === undefined) return timeOf(hhmm, ctx);
  const ms = hhmmAfter(hhmm, releaseAt);
  return ms === null ? bad(`not a time: ${hhmm}`) : ms;
}

const DELAY = /^(\d{1,3})M$/;

/**
 * The release words `words` consists of, in their order: `REL`, `REL @hhmm` or `HFR`, then `VOID hhmm`; in a clearance
 * (`withDelay`) `HFR <n>M` too, the expected delay (4-3-4 b 2). The fact judges what goes with what.
 * @returns {{ release?: 'REL'|'HFR', at?: number, voidAt?: number, expectedDelay?: number } | { refusal }} BAD_ARGS for
 *   any other word
 */
function releaseWords(words, ctx, withDelay = false) {
  const out = {};
  let i = 0;
  if (words[i] === 'REL' || words[i] === 'HFR') out.release = words[i++];
  if (withDelay && out.release === 'HFR' && DELAY.test(words[i] ?? '')) out.expectedDelay = Number(DELAY.exec(words[i++])[1]);
  if (out.release === 'REL' && words[i]?.startsWith('@')) {
    const t = timeOf(words[i++].slice(1), ctx);
    if (isRefusal(t)) return t;
    out.at = t;
  }
  if (words[i] === 'VOID') {
    if (words[i + 1] === undefined) return bad('VOID needs a time');
    const t = voidOf(words[i + 1], out.at, ctx);
    if (isRefusal(t)) return t;
    out.voidAt = t;
    i += 2;
  }
  return noMoreThan(words, i) ?? out;
}

const RELEASE_HEADS = ['REL', 'HFR', 'VOID'];

/** C … : as filed, via a route, or to a limit, the limit with a route or as filed too. */
function cleared(words, ctx) {
  const [, first] = words;
  const named = first !== undefined && first !== 'VIA' && !RELEASE_HEADS.includes(first);
  const to = named ? limit(first, ctx) : null;
  if (isRefusal(to)) return to;
  // C <LIMIT> alone amends the limit of a clearance that stands; with none yet it is the clearance (4-2-1 a).
  if (named && words.length === 2 && subjectFact(ctx, 'clearance')?.state !== 'NONE') return to;
  const from = named ? 2 : 1;
  const via = words[from] === 'VIA';
  const start = via ? from + 1 : from;
  const tail = words.findIndex((w, i) => i >= start && RELEASE_HEADS.includes(w));
  const end = tail < 0 ? words.length : tail;
  if (!via && end > start) return noMoreThan(words, start);
  const release = releaseWords(words.slice(end), ctx, true);
  if (isRefusal(release)) return release;
  const { at, ...rest } = release;
  const args = { ...(to ? to.args : {}), ...rest, ...(at === undefined ? {} : { releaseAt: at }) };
  if (!via) return { kind: 'clear', args: { asFiled: true, ...args } };
  const route = typedRoute(words.slice(start, end), ctx);
  return isRefusal(route) ? route : { kind: 'clear', args: { route, ...args } };
}

function limit(word, ctx) {
  // LTAG is a point of the real map too: as a fix it left every arrival without a destination (2026-12-27).
  if (ctx.lookups.isFix(word) && ctx.lookups.isAirport?.(word) !== true) return { kind: 'limit', args: { limit: word } };
  return isIcao(word) ? { kind: 'limit', args: { limit: word, destination: word } } : refuse('UNKNOWN_FIX', { detail: word });
}

/** REL or VOID: a release, its times. */
function released(words, ctx) {
  const got = releaseWords(words, ctx);
  if (isRefusal(got)) return got;
  const { release: _said, ...times } = got;
  return { kind: 'released', args: times };
}

function held(words) {
  const m = DELAY.exec(words[1] ?? '');
  return noMoreThan(words, 2) ?? (m ? { kind: 'holdRelease', args: { expectedDelay: Number(m[1]) } } : bad('HFR needs the expected delay, as 10M'));
}

module.exports = grammarOf('clearance', {
  '^C$': cleared,
  '^REL$': released,
  '^VOID$': released,
  '^HFR$': held,
});
