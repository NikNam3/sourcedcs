'use strict';

// What an automatic Center does for a departure at the empty Positions of a field it covers (docs/adr/0221; worked-by.js), the first duty that is due.
// Pure and without a memory, as center-duties.js is, whose duties come first. Taxi and takeoff are nobody's there: the pilot goes by itself.
//   1  no clearance yet                          C, as filed (4-3-1)
//   2  no altitude yet                           the filed one (4-3-2 e)
//   3  a Position further on is worked by the same Center, or is its own       HO <it>: from Delivery on to the Center, one after the other

const { centerDuty } = require('./center-duties.js');

/** @param {object} q center-duties.js's, `filedLevel()`: the filed altitude as typed, or null, and `onward()`: the one Position further on that the same Center works, offered now, the Center itself before all others, or null */
function departureDuty(q) {
  const { pos, flight: { facts }, requests, lostS } = q;
  const isOpen = requests.some(r => r.fact === 'control' && ['OPEN', 'STANDING_BY'].includes(r.state));
  const isKept = lostS === null && facts.control.state === 'HELD' && facts.control.values.holder === pos && !isOpen && facts.frequency.state !== 'SENT';
  if (!isKept) return centerDuty(q);
  if (facts.clearance.state === 'NONE') return { enter: 'C' };
  const { alt, lo } = facts.vertical.values;
  if (alt === null && lo === null && q.filedLevel() !== null) return { enter: q.filedLevel() };
  const to = q.onward();
  return to === null ? null : { enter: `HO ${to}` };
}

module.exports = { departureDuty };
