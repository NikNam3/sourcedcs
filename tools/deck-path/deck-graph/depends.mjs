// What has to come before what, from the spots and the elevators alone. No path finding, no times.
// Ground: who parks on a spot waits until whoever stands on the same ground has left.   Elevator: when it moves only those who ride are on it.
const startOf = (g, id) => g.nodes.find(n => n.key === `jet ${id}`), by = (g) => Object.fromEntries(g.nodes.map(n => [n.key, n]));
/** always: true in every plan (a start is only stood on at the beginning, an end only from when it is parked on)   either: two stops on the same ground, one after the other, the order is free */
export function dependsOf(g) {
  const N = by(g), always = [], either = [], lifts = [...new Set(g.nodes.filter(n => n.down).map(n => n.down))];
  for (const [p, q] of g.clash) { const a = N[p], b = N[q], r = { JET: 0, STANDBY: 1, PLACE: 2 }, [x, y] = r[a.is] <= r[b.is] ? [a, b] : [b, a]; if (x.is === y.is) { if (x.is === 'STANDBY') either.push([x.key, y.key]); } else always.push({ a: x.key, b: y.key, why: 'GROUND' }); }
  for (const no of lifts) for (const n of g.nodes) if (n.on === no) always.push(n.is === 'JET' ? { a: n.key, b: `lift ${no}`, why: 'LIFT' } : { a: `lift ${no}`, b: n.key, why: 'LIFT' });
  const picked = g.nodes.filter(n => n.down).flatMap(n => [{ a: n.key, b: `lift ${n.down}`, why: 'RIDES' }, ...(n.up ? [{ a: `lift ${n.up}`, b: n.key, why: 'RIDES' }] : [])]); // only if a jet takes that option: on it before it goes down, off it once it is up
  return { always, either, picked, lifts };
}
/** The dependency graph of one plan.   pick: { id: [jet, …stop, end] } one option for each jet   rides: [{ no, down: [id], up: [id] }] in order for each elevator: down with those, up again with these
 *  A node is one move of a jet (`id`, or `id:1` and `id:2`) or one ride. `either`: pairs of arrows, one of the two has to hold */
export function arrowsOf(g, pick, rides) {
  const N = by(g), E = [], moves = {}, add = (a, b, why) => { if (a !== b && !E.some(e => e.a === a && e.b === b && e.why === why)) E.push({ a, b, why }); }, clash = new Set(g.clash.flatMap(([a, b]) => [`${a}|${b}`, `${b}|${a}`])), same = (a, b) => a === b || clash.has(`${a}|${b}`), rideKey = (r, i) => `ride ${r.no}/${rides.slice(0, i).filter(q => q.no === r.no).length}`, keys = rides.map(rideKey);
  // who stands where, from which node until which: { spot, from, to }
  const stands = [], either = [], isStay = (id) => pick[id].length === 2 && g.edges.some(e => e.isStay && e.a === pick[id][0] && e.b === pick[id][1]);
  for (const [id, w] of Object.entries(pick)) { const last = N[w.at(-1)], stop = w.length === 3 ? N[w[1]] : null, one = stop ? `${id}:1` : id, two = stop ? `${id}:2` : id; moves[id] = { one, two, stop, last }; stands.push({ id, spot: w[0], from: null, to: one, on: N[w[0]].on }); if (stop?.is === 'STANDBY') stands.push({ id, spot: stop.key, from: one, to: two, on: null }); if (last.is === 'PLACE') stands.push({ id, spot: last.key, from: two, to: null, on: last.on }); if (stop) add(one, two, 'SAME'); if (isStay(id)) moves[id].isStay = true; }
  for (const x of stands) for (const o of stands) if (x.id !== o.id && x.from && o.to && same(x.spot, o.spot)) { if (!o.from || !x.to) add(o.to, x.from, 'GROUND'); else if (x.id < o.id) either.push([{ a: o.to, b: x.from, why: 'GROUND' }, { a: x.to, b: o.from, why: 'GROUND' }]); }
  rides.forEach((r, i) => { const k = keys[i], before = rides.findLastIndex((q, j) => j < i && q.no === r.no), isLast = !rides.some((q, j) => j > i && q.no === r.no); if (before >= 0) add(keys[before], k, 'LIFT');
    for (const id of r.down) { const m = moves[id], t = m.stop?.is === 'DOWN_UP' ? m.one : m.two; add(t, k, 'LIFT'); if (before >= 0) add(keys[before], t, 'LIFT'); } // on it once it is back up
    for (const id of r.up) { add(k, moves[id].two, 'LIFT'); const d = rides.findIndex(q => q.down.includes(id)); if (d >= 0 && d !== i) add(keys[d], k, 'LIFT'); const next = rides.findIndex((q, j) => j > i && q.no === r.no); if (next >= 0) add(moves[id].two, keys[next], 'LIFT'); }
    for (const s of stands) if (s.on === r.no) { if (!s.from && !r.down.includes(s.id) && before < 0) add(s.to, k, 'LIFT'); if (!s.to && isLast) add(k, s.from, 'LIFT'); } });
  return { nodes: [...Object.values(moves).flatMap(m => (m.one === m.two ? [m.one] : [m.one, m.two])), ...keys], edges: E, either };
}
