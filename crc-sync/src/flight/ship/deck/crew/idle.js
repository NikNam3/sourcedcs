'use strict';

// Where those go who have nothing to do, as people on a real deck do (CV NATOPS 7.4.4, 7.4.6: nobody without a job is out there while jets launch and land, the crews stand by in their places). Pure.
//   placeOfIdle(m, now, quietMs)   STAY: the next job may be here · GROUP: with his own · ISLAND: a long break, but for a few of each group who stay out
//     m { id, jacket, idleSince, cat }   `quietMs` until something is to happen on deck, Infinity: nothing is known
//   standsOf(anchor, ids, { seed })   { id: { f, r, h } }   small loose groups round it, who face each other; the same ids always stand the same
//   groupOf(m)                     which of the plan's group places is his
//   leavesNow(id, now)             they do not all set out in the same second

const STAY_MS = 60_000, BREAK_MS = 20 * 60_000, OUT_OF = 4; // of so many one stays out in a long break
const RING_M = 0.75, APART_M = 3.2, LOOSE_M = 0.25, TURNS = 6;

const hash = (text) => [...text].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
const part = (text) => (hash(text) % 1000) / 1000;

const GROUPS = Object.freeze({ YELLOW: 'directors', BROWN: 'captains', WHITE: 'safety', GREEN: 'gear' });
const groupOf = (m) => (m.cat === null || m.cat === undefined ? GROUPS[m.jacket] : `catapult${m.cat}`);

function placeOfIdle(m, now, quietMs) {
  if (now - m.idleSince < STAY_MS) return 'STAY';
  return quietMs >= BREAK_MS && hash(m.id) % OUT_OF !== 0 ? 'ISLAND' : 'GROUP';
}

/** Twos to fours, never one alone unless he is the only one. */
function sizesOf(n, seed) {
  const sizes = [];
  for (let left = n, i = 0; left > 0; i += 1) { const want = 2 + hash(`${seed}${i}`) % 3, size = left - want === 1 ? (want === 4 ? 3 : want + 1) : Math.min(want, left); sizes.push(size); left -= size; }
  return sizes;
}

function standsOf({ f, r, along = 0 }, ids, { seed = 'deck' } = {}) {
  const all = [...ids].sort(), out = {}, a = along * Math.PI / 180;
  let i = 0;
  sizesOf(all.length, seed).forEach((size, g) => {
    const c = { f: f + g * APART_M * Math.cos(a), r: r + g * APART_M * Math.sin(a) }, turn = part(`${seed}${g}t`) * 360, wide = RING_M * (size === 4 ? 1.25 : size === 3 ? 1.1 : 1);
    for (let k = 0; k < size; k += 1, i += 1) {
      const id = all[i], deg = turn + k * 360 / size, rad = deg * Math.PI / 180, out_ = wide + (part(id) - 0.3) * LOOSE_M;
      out[id] = { f: c.f + out_ * Math.cos(rad), r: c.r + out_ * Math.sin(rad), h: (deg + 180 + (part(`${id}h`) - 0.5) * 50 + 360) % 360 };
    }
  });
  return out;
}

const leavesNow = (id, now) => Math.floor(now / 1000) % TURNS === hash(id) % TURNS;

module.exports = { placeOfIdle, standsOf, groupOf, leavesNow, STAY_MS, BREAK_MS };
