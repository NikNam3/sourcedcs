'use strict';

// Whether everybody still gets where he goes once one more stands somewhere (the human, 2026-12-31). Pure.
//   createKeptOpen(plan, effort)   for one respot in the head (run.js):
//     canLeave(jet, others)          it gets out to the open deck past those
//     canReach(place, others)        the place is reached from the open deck past those
//     isLost(what, others, one)      it could with `others` and cannot any more with `one` besides; `what` { jet } or { place }
// The way found last is remembered for each: a new one is only looked for when somebody stands in that one.

const G = require('../geometry.js'), F = require('./finder.js');

const FROM_M = [0, 40, -40, 80], CLEAR_M = 20; // along the ship from the middle of the open deck: the first spot nobody stands at
const pos = ({ f, r, h }) => ({ f, r, h }), nameOf = (o) => `${o.type}${o.f},${o.r},${o.h}`;

function createKeptOpen(plan, effort) {
  const known = new Map(), answers = new Map(), [f0, r0] = plan.open;
  const ask = (from, to, type, others) => ({ plan, from, to, type, others, towed: [], isShut: () => false });
  const isStillOpen = (name, type, others) => { const k = known.get(name); return Boolean(k) && F.isOpen(ask(k.from, k.to, type, others), k.way); };

  function look(name, at, isOut, others) {
    const p = FROM_M.map(m => ({ f: f0 + m, r: r0 })).find(x => !others.some(o => G.gap(o, x) < CLEAR_M)); if (!p) return false;
    for (const h of [0, 180]) {
      const [from, to] = isOut ? [pos(at), { ...p, h }] : [{ ...p, h }, pos(at)], way = F.find({ ...ask(from, to, at.type, others), effort: { left: effort } });
      if (way) { known.set(name, { from, to, way }); return true; }
    }
    return false;
  }
  function can(at, isOut, others) {
    const name = `${isOut ? 'out' : 'in'} ${nameOf(at)}`, key = `${name};${others.map(nameOf).sort().join(';')}`;
    if (!answers.has(key)) answers.set(key, isStillOpen(name, at.type, others) || look(name, at, isOut, others));
    return answers.get(key);
  }
  const canLeave = (jet, others) => can(jet, true, others), canReach = (place, others) => can(place, false, others);
  function isLost({ jet, place }, others, one) {
    const at = jet ?? place, isOut = jet !== undefined;
    if (!can(at, isOut, others)) return false;
    return !isStillOpen(`${isOut ? 'out' : 'in'} ${nameOf(at)}`, at.type, [one]) && !can(at, isOut, [...others, one]);
  }
  return { canLeave, canReach, isLost };
}

module.exports = { createKeptOpen };
