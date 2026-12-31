'use strict';
// The line finder for one tow with a line given by hand, for deck-vertex.html (its page and its workers). Bundled by build-vertex.mjs.
const CRC = 'crc4', D = `${CRC}/src/flight/ship/deck/`, W = require(`${D}way.js`), L = require(`${D}way-line.js`), plan = require(`${D}plans/nimitz.js`), { TYPES } = require(`${D}types.js`), { withTug } = require('./order.cjs')(CRC);
const made = new Map();
function queryOf(a) { if (!made.has(a.key)) { const others = a.jets, from = a.from, to = a.to; made.set(a.key, { plan, from, to, type: a.type, others, towed: [], isShut: withTug(plan, a.type, others, [from, to], () => false), effort: { left: 1e9 } }); } return made.get(a.key); }
const halfOf = (a) => TYPES[a.type].halfWidthM + 0.5;
/** Where each piece is narrower than the jet needs: [{ f, r }]; straight out of a place by the rule the line has for that. */
function narrowAt(a, row, stubs) { const q = queryOf(a), bad = [], own = TYPES[a.type].halfWidthM; let scene = null; for (let i = 1; i < row.length; i += 1) { const x = row[i - 1], y = row[i], isOut = (i === 1 && stubs[0]) || (i === row.length - 1 && stubs[1]), half = isOut ? own : halfOf(a);
  if (isOut) { scene ??= L.sceneOf(q, halfOf(a)); if (i === 1 ? scene.isOutOf(x, y, own) : scene.isOutOf(y, x, own)) continue; }
  const n = Math.max(1, Math.ceil(Math.hypot(x.f - y.f, x.r - y.r) * 2)); for (let k = 0; k <= n; k += 1) { const p = { f: x.f + (y.f - x.f) * k / n, r: x.r + (y.r - x.r) * k / n }; if (L.freeAt(q, p, half) < half - 0.1) bad.push(p); } } return bad; }
globalThis.vertexCore = {
  halfOf, narrowAt, lines: (a) => [...L.linesOf(queryOf(a))].map(({ row, cost, stubs }) => ({ row, cost, stubs })),
  /** The way of the finder before the line. */
  old: (a) => W.findWay(queryOf(a)),
  find(a, row, stubs, isTold = true) { const log = isTold ? { steps: [], last: {} } : null, t0 = performance.now(), x = W.lineWay({ ...queryOf(a), lines: [{ row, stubs, cost: 0 }], log }); return { legs: x.legs, ms: performance.now() - t0, steps: log?.steps ?? null, isNarrow: narrowAt(a, row, stubs).length > 0, m: x.legs ? W.lengthOf(x.legs) : 0 }; },
};
if (typeof WorkerGlobalScope !== 'undefined') onmessage = ({ data: d }) => { const x = vertexCore.find(d.a, d.row, d.stubs, d.isTold); postMessage({ ...x, id: d.id, n: d.n }); };
