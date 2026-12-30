'use strict';

// Where those go who have nothing to do, as people on a real deck do (CV NATOPS 7.4.4, 7.4.6: nobody without a job is out there while jets launch and land, the crews stand by in their places). Pure.
//   placeOfIdle(m, now, quietMs)   STAY: the next job may be here · GROUP: with his own · ISLAND: a long break, but for a few of each group who stay out
//     m { id, jacket, idleSince, cat }   `quietMs` until something is to happen on deck, Infinity: nothing is known
//   standAt(p, others)             JOIN, NEW or null: they stand in loose groups of two to four, well apart, never in a crowd. `others` [{ id, p }] who stand there or are on their way · isCrowded(p, others)  one who stands there goes
//   groupOf(m)                     which of the plan's group places is his
//   moodOf(id, now)                what he feels like doing, null: nothing new
//   leavesNow(id, now)             they do not all set out in the same second

const STAY_MS = 60_000, BREAK_MS = 20 * 60_000, OUT_OF = 4; // of so many one stays out in a long break
const MOOD_MS = 20_000, MOOD_MORE_MS = 45_000; // so long, and up to so much more, until he feels like something else
const TALK_M = 2, GROUP_APART_M = 3.6, TURNS = 6;

const hash = (text) => [...text].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
const gap = (a, b) => Math.hypot(a.f - b.f, a.r - b.r);

const GROUPS = Object.freeze({ YELLOW: 'directors', BROWN: 'captains', WHITE: 'safety', GREEN: 'gear' });
const groupOf = (m) => (m.cat === null || m.cat === undefined ? GROUPS[m.jacket] : `catapult${m.cat}`);

function placeOfIdle(m, now, quietMs) {
  if (now - m.idleSince < STAY_MS) return 'STAY';
  return quietMs >= BREAK_MS && hash(m.id) % OUT_OF !== 0 ? 'ISLAND' : 'GROUP';
}

/** How many a group is that began with him: twos to fours. */
const sizeOf = (id) => 2 + hash(`${id}n`) % 3;
/** Whether somebody may stand at p among those who stand about: `JOIN` one group that is not full yet, `NEW` well away from all, or null: he would make a crowd. */
function standAt(p, others) {
  const near = others.filter(o => gap(o.p, p) < GROUP_APART_M);
  if (!near.length) return 'NEW';
  const talk = near.filter(o => gap(o.p, p) <= TALK_M);
  if (!talk.length) return null;
  const group = [...talk];
  for (const m of group) for (const o of others) if (!group.includes(o) && gap(o.p, m.p) <= TALK_M) group.push(o);
  return near.every(o => group.includes(o)) && group.length < Math.min(...group.map(o => sizeOf(o.id))) ? 'JOIN' : null;
}

/** One who stands stays where he is, as long as no more than four are together: those near him, those near them, and so on. */
function isCrowded(p, others) {
  const group = others.filter(o => gap(o.p, p) <= TALK_M);
  for (const m of group) { if (group.length > 3) return true; for (const o of others) if (!group.includes(o) && gap(o.p, m.p) <= TALK_M) group.push(o); }
  return group.length > 3;
}
/** What he feels like doing now, or null: nobody stands like a post, and no two do the same at the same time. Said once, in the first seconds of it.
 *  SHIFT a step or two · JOIN others who stand together · STROLL to look at something, sometimes with who stands beside him (`isPair`) · HOME back to where his own stand */
function moodOf(id, now) {
  const long = MOOD_MS + hash(`${id}l`) % MOOD_MORE_MS, t = now + hash(id) % long, n = Math.floor(t / long), x = hash(`${id} ${n}`) % 100;
  if (t % long >= TURNS * 1000) return null;
  const what = x < 20 ? null : x < 52 ? 'SHIFT' : x < 74 ? 'JOIN' : x < 90 ? 'STROLL' : 'HOME';
  return what && { what, n: `${id} ${n}`, isPair: hash(`${id} ${n} pair`) % 2 === 0 };
}
/** Where he likes to stand about, somewhere round his group's place: no two think alike, so they spread out. */
function ownPlace(id, anchor, within) {
  const a = hash(id) % 360 * Math.PI / 180, m = within * Math.sqrt((hash(`${id}m`) % 100) / 100);
  return { f: anchor.f + m * Math.cos(a), r: anchor.r + m * Math.sin(a) };
}

const leavesNow = (id, now) => Math.floor(now / 1000) % TURNS === hash(id) % TURNS;

module.exports = { moodOf, placeOfIdle, ownPlace, standAt, isCrowded, groupOf, leavesNow, STAY_MS, BREAK_MS };
