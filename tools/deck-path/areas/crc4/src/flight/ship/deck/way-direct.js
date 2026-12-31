'use strict';
// The line with its bends made round: straight along the line, which is known to be free, and over every bend one curve (a turn, a straight, a turn), the widest that fits. One way about all the way. Trial.
const { course, bendOf, onward } = require('./way-line.js');
const G = require('./geometry.js');
const RADII = [25, 18, 13, 9, 7], OFF = [3, 6, 10, 15, 22, 32], STEP = 1.5, SPAN = 3;
const sum = (c) => Math.abs(c.first) + Math.abs(c.last);

/** { legs, gear, tried, looked } or null. tools: { isRoom, isClear, curvesTo, placesOf } */
function direct({ from, to }, { row, stubs }, t, notes) {
  const gearsAt = (e, p, q, isStub) => { const d = Math.abs(bendOf(e.h, course(p, q))); return isStub ? [d < 90 ? 1 : -1] : d < 60 ? [1, -1] : d > 120 ? [-1, 1] : [1, -1]; };
  const a = gearsAt(from, row[0], row[1], stubs[0]), b = gearsAt(to, row.at(-2), row.at(-1), stubs[1]), gears = a.filter(g => b.includes(g)); notes.gears = gears.length; let best = null;
  for (const gear of gears) { const legs = along(gear); if (legs) { best = { places: legs, gear }; break; } }
  return best;

  function along(gear) {
    const flip = (p) => (gear > 0 ? p : { ...p, h: p.h + 180 }), start = flip(from), goal = flip(to), n = row.length - 1, hs = row.slice(1).map((p, i) => course(row[i], p)), long = row.slice(1).map((p, i) => G.gap(row[i], p));
    const room = (p) => { notes.looked += 1; return t.isRoom(flip(p)); }, dead = new Set();
    // from a place on piece i, so far along it (null: the start itself), on to a later piece or into the goal
    function go(at, i, m) {
      const key = `${i},${m === null ? 'S' : Math.round(m)}`; if (dead.has(key)) return null;
      if (m !== null && i === n - 1 && Math.abs(bendOf(hs[i], goal.h)) < 0.5) return [goal];
      const tries = [];
      for (let j = m === null ? i : i + 1; j <= Math.min(n - 1, i + SPAN); j += 1) {
        const bend = Math.abs(bendOf(at.h, hs[j])), leave = m === null ? [null] : OFF.map(o => long[i] - o).filter(x => x > m + 0.01), aims = OFF.filter(o => o < long[j]).map(o => ({ j, m: o, p: { ...onward(row[j], hs[j], o), h: hs[j] } }));
        if (m !== null) leave.push(m);
        for (const l of leave) for (const x of aims) for (const radius of RADII) for (const c of t.curvesTo(l === null || l === m ? at : { ...onward(row[i], hs[i], l), h: hs[i] }, x.p, radius)) if (sum(c) < bend + 70 && sum(c) < 230) tries.push({ l, x, c, cost: costOf(c, l, m) + long.slice(i, j).reduce((s, v) => s + v, 0) * 0 + togo(j, x.m) });
      }
      // into the goal from here
      if (i >= n - SPAN) { const bend = Math.abs(bendOf(at.h, goal.h)), leave = m === null ? [null] : [m, ...OFF.map(o => long[i] - o).filter(x => x > m + 0.01)]; for (const l of leave) for (const radius of RADII) for (const c of t.curvesTo(l === null || l === m ? at : { ...onward(row[i], hs[i], l), h: hs[i] }, goal, radius)) if (sum(c) < bend + 70 && sum(c) < 230) tries.push({ l, x: null, c, cost: costOf(c, l, m) }); }
      tries.sort((p, q) => p.cost - q.cost);
      for (const { l, x, c } of tries) {
        if (notes.tried >= 400) return null; notes.tried += 1;
        const begin = l === null || l === m ? at : { ...onward(row[i], hs[i], l), h: hs[i] }, all = t.placesOf(begin, c, STEP, room), isFree = !!all && t.isClear([[begin, ...all].map(flip)]);
        notes.log?.push({ t: 'try', i, l, begin: flip(begin), x: x && { j: x.j, m: x.m }, c, places: (all ?? t.placesOf(begin, c, STEP, () => true)).map(flip), isFree, isBetween: !!all && !isFree }); if (!isFree) continue; notes.looked += 3 * all.length;
        const rest = x ? go(x.p, x.j, x.m) : []; if (rest) return [...(begin === at ? [] : [begin]), ...all, ...rest];
      }
      dead.add(key); notes.log?.push({ t: 'back', i, m }); return null;
    }
    const togo = (j, m) => long[j] - m + long.slice(j + 1).reduce((s, v) => s + v, 0);
    const costOf = (c, l, m) => (l === null ? 0 : l - m) + c.straight + sum(c) * Math.PI / 180 * c.radius + sum(c) * 0.15 + (c.radius < 9 ? 3 : 0);
    const found = go(start, 0, null); return found && [start, ...found].map(flip);
  }
}
module.exports = { direct };
