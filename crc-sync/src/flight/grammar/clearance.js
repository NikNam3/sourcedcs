'use strict';

// The clearance fact's typed tokens (STATE-MODEL-PLAN-S1 Task 5; questions.md Q12 c):
//   C [REL [@hhmm]|HFR] [VOID hhmm]                cleared as filed (TBL 2-3-11), the untowered release with it (4-3-4)
//   C VIA <route…> [REL [@hhmm]|HFR] [VOID hhmm]   cleared via a route (local); DCT and the route's own aerodromes are
//                                                  left out (route-words.js)
//   C <ICAO> / C <FIX>                             clearance limit: an airport (also the destination) or a fix (TBL
//                                                  2-3-11 A, F); a name the map knows as a fix is the fix
//   REL [@hhmm] [VOID hhmm]                        the release owner's release, earliest time, void time (4-3-4 a, c, f)
//   VOID hhmm                                      a release with a void time (local)
//   HFR <n>M                                       release held, expected delay in minutes (local; 4-3-4 b 2)
// Times are hhmm resolved against ctx.now (grammar/time.js); a void time typed with a release time is the first such
// instant after it (hhmmAfter). The transition refuses a void time already past (4-3-4 f).

const { refuse, isRefusal } = require('../refusal.js');
const { hhmmToMs, hhmmAfter } = require('./time.js');
const { grammarOf, noMoreThan } = require('./words.js');
const { routeWords, routeEnds } = require('./route-words.js');
const { isIcao } = require('../facts/clearance-args.js');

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

/**
 * The release words `words` consists of, in their order: `REL`, `REL @hhmm` or `HFR`, then `VOID hhmm`.
 * @returns {{ release?: 'REL'|'HFR', at?: number, voidAt?: number } | { refusal }} BAD_ARGS for any other word
 */
function releaseWords(words, ctx) {
  const out = {};
  let i = 0;
  if (words[i] === 'REL' || words[i] === 'HFR') out.release = words[i++];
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

/** C … : as filed, via a route, or to a limit. */
function cleared(words, ctx) {
  const [, first] = words;
  if (first !== undefined && first !== 'VIA' && !RELEASE_HEADS.includes(first)) return noMoreThan(words, 2) ?? limit(first, ctx);
  const start = first === 'VIA' ? 2 : 1;
  const tail = words.findIndex((w, i) => i >= start && RELEASE_HEADS.includes(w));
  const end = tail < 0 ? words.length : tail;
  const release = releaseWords(words.slice(end), ctx);
  if (isRefusal(release)) return release;
  const { at, ...rest } = release;
  const args = { ...rest, ...(at === undefined ? {} : { releaseAt: at }) };
  if (start === 1) return { kind: 'clear', args: { asFiled: true, ...args } };
  const route = routeWords(words.slice(start, end), routeEnds(ctx));
  return route.length > 0 ? { kind: 'clear', args: { route, ...args } } : bad('missing route');
}

function limit(word, ctx) {
  if (ctx.lookups.isFix(word)) return { kind: 'limit', args: { limit: word } };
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
  const m = /^(\d{1,3})M$/.exec(words[1] ?? '');
  return noMoreThan(words, 2) ?? (m ? { kind: 'holdRelease', args: { expectedDelay: Number(m[1]) } } : bad('HFR needs the expected delay, as 10M'));
}

module.exports = grammarOf('clearance', {
  '^C$': cleared,
  '^REL$': released,
  '^VOID$': released,
  '^HFR$': held,
});
