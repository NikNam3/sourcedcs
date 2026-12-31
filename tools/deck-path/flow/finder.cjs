'use strict';
// The way finder of ../deck-areas (line, circles, searches; crc/…/way.js lineWay) as the planner asks for it. Pure.
//   find(q)      legs or null; q as for way.js findWay. `by`: those that may be why; with none, everybody, so that "none" is only believed while nobody has moved
//   isOpen(q, legs)   whether a way found before can still be gone, by the same distances it was found with
// Whoever meets one that rolls waits (order.cjs): no way is looked for round those that move.
module.exports = (CRC) => {
  const D = `${CRC}/src/flight/ship/deck/`, W = require(`${D}way.js`), { roomFor, clearBetween } = require(`${D}way-room.js`), { squaresOf } = require(`${D}squares.js`), NEAR_M = 0.55, count = { asked: 0, none: 0, noBar: 0, ms: 0, reused: 0, stale: 0 };
  function find(q) {
    const t = performance.now(), { legs, notes } = W.lineWay({ ...q, towed: [] }), took = performance.now() - t, isGood = legs && (!q.isTowable || q.isTowable(legs)); count.asked += 1; count.ms += performance.now() - t; globalThis.ASKED?.push({ ms: took, is: !!legs, searches: notes.searches, lines: notes.lines, whole: notes.isWhole, turned: notes.turned, q: { from: q.from, to: q.to, type: q.type, others: q.others } }); if (!legs) count.none += 1; else if (!isGood) count.noBar += 1;
    if (!isGood) { for (const o of q.others) q.by?.add(o); return null; } return legs;
  }
  function isOpen(q, legs) { const one = { ...q, by: undefined, effort: undefined, squares: squaresOf(q.others), apart: NEAR_M }, isRoom = roomFor(one); const is = legs.every(l => l.every(isRoom)) && clearBetween(one)(legs) && W.isTugOpen(one, legs); count[is ? 'reused' : 'stale'] += 1; return is; }
  return { find, isOpen, count };
};
