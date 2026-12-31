'use strict';
// The line finder for one tow with a line given by hand, for deck-vertex.html (its page and its workers). Bundled by build-vertex.mjs.
const CRC = 'crc4', D = `${CRC}/src/flight/ship/deck/`, W = require(`${D}way.js`), L = require(`${D}way-line.js`), plan = require(`${D}plans/nimitz.js`), { TYPES } = require(`${D}types.js`), { withTug } = require('./order.cjs')(CRC);
const made = new Map();
function queryOf(a) { if (!made.has(a.key)) { const others = a.jets, from = a.from, to = a.to; made.set(a.key, { plan, from, to, type: a.type, others, towed: [], isShut: withTug(plan, a.type, others, [from, to], () => false), effort: { left: 1e9 } }); } return made.get(a.key); }
const halfOf = (a) => TYPES[a.type].halfWidthM + 0.5;
/** Where a piece is narrower than the line's own rule allows: [{ f, r }]. */
function narrowAt(a, row, stubs = [false, false]) { const scene = L.sceneOf(queryOf(a), halfOf(a)); return row.slice(1).flatMap((y, i) => ((stubs[0] && i === 0) || (stubs[1] && i === row.length - 2) ? [] : scene.crossed(row[i], y, halfOf(a) - 1).map(({ f, r }) => ({ f, r })))); } // not the pieces straight out of a place: somebody may be parked nearer there
globalThis.vertexCore = {
  halfOf, narrowAt, lines: (a) => [...L.linesOf(queryOf(a))].map(({ row, cost, stubs }) => ({ row, cost, stubs })),
  /** The way of the finder before the line. */
  old: (a) => W.findWay(queryOf(a)),
  find(a, row, stubs, isTold = true) { const log = isTold ? { steps: [], last: {} } : null, t0 = performance.now(), x = W.lineWay({ ...queryOf(a), lines: [{ row, stubs, cost: 0 }], log }); return { legs: x.legs, ms: performance.now() - t0, steps: log?.steps ?? null, isNarrow: narrowAt(a, row, stubs).length > 0, m: x.legs ? W.lengthOf(x.legs) : 0 }; },
};
if (typeof WorkerGlobalScope !== 'undefined') onmessage = ({ data: d }) => { const x = vertexCore.find(d.a, d.row, d.stubs, d.isTold); postMessage({ ...x, id: d.id, n: d.n }); };
