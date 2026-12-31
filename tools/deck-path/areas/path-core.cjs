'use strict';
// One jet, one goal, nothing under way: what the way finder says, for deck-path.html. Bundled by build-path.mjs.
const CRC = 'crc', D = `${CRC}/src/flight/ship/deck/`, W = require(`${D}way.js`), plan = require(`${D}plans/nimitz.js`), { withTug, turned } = require('./order.cjs')(CRC), { tugOf, toJet, posAt, isDeck } = require('./road.cjs')(CRC), { gapOf } = require(`${D}outline.js`);
const turnOf = (l) => l.slice(1).reduce((q, p, i) => q + Math.abs(((p.h - l[i].h) % 360 + 540) % 360 - 180), 0);
globalThis.wayFinder = {
  plan, tugOf, posAt, isDeck,
  find({ jet, goal, others, isQuick = false, isTugLooked = true }) {
    const by = new Set(), t0 = performance.now(), ends = [jet, goal], isOpen = () => false, q = { plan, from: jet, to: goal, type: jet.type, others, towed: [], by, isShut: isTugLooked ? withTug(plan, jet.type, others, ends, isOpen, by) : isOpen, effort: { left: 60000 } };
    let legs = W.findWay({ ...q, isQuick: true }), how = 'curves'; const quickMs = performance.now() - t0; if (!legs && !isQuick) { legs = W.findWay(q); how = q.how ?? 'search'; }
    const ms = performance.now() - t0; if (!legs) return { legs: null, ms, quickMs, by: [...by] }; legs = turned(plan, jet.type, legs, others);
    let jetGap = Infinity, tugGap = Infinity; for (const p of legs.flat()) { const at = { ...p, type: jet.type }, t = tugOf(at); for (const o of others) { if (Math.hypot(o.f - p.f, o.r - p.r) > 32) continue; jetGap = Math.min(jetGap, gapOf(at, o)); tugGap = Math.min(tugGap, toJet(o, t)); } }
    return { legs, how, ms, quickMs, jetGap, tugGap, s: W.towedMs(legs) / 1000, parts: legs.map(l => { const [a, b] = l, h = a.h * Math.PI / 180; return { isPushed: b && (b.f - a.f) * Math.cos(h) + (b.r - a.r) * Math.sin(h) < 0, m: W.lengthOf([l]), deg: turnOf(l) }; }) };
  },
};
