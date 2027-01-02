// The options graph: what every jet could do, from the deck, the end position and the standby spots. No path finding, no times, no order.
//   optionsOf({ jets, ends, spots: { type: [spot] }, lifts: [no], over(no, p), gap(a, b) })   { nodes, edges, clash, jets: { id: { options, n } } }
// A jet goes by one of: stay · its end · a stop, then its end.   end: a place for its type, or below for good (only a type with more jets than places)   stop: a standby spot, or below and up again, by any elevators that run
export function optionsOf({ jets, ends, spots, lifts, over, gap }) {
  const nodes = [], edges = [], add = (n) => { nodes.push(n); return n; }, far = (a, b) => Math.hypot(a.f - b.f, a.r - b.r), types = [...new Set(jets.map(j => j.type))], of = {};
  for (const type of types) {
    const its = jets.filter(j => j.type === type), places = ends.filter(p => p.type === type), down = its.length - places.length; // so many go below for good
    const starts = its.map(j => add({ key: `jet ${j.id}`, is: 'JET', id: j.id, type, at: j, on: lifts.find(no => over(no, j)) ?? null }));
    const stops = [...spots[type].map((p, i) => add({ key: `${type} standby ${i + 1}`, is: 'STANDBY', type, no: i + 1, at: p })), ...lifts.flatMap(a => lifts.map(b => add({ key: `${type} down ${a} up ${b}`, is: 'DOWN_UP', type, down: a, up: b })))];
    const goals = [...places.map(p => add({ key: `place ${p.no + 1}`, is: 'PLACE', type, no: p.no + 1, at: p, on: lifts.find(no => over(no, p)) ?? null })), ...(down > 0 ? lifts.map(no => add({ key: `${type} below ${no}`, is: 'BELOW', type, down: no })) : [])];
    for (const s of stops) for (const g of goals) if (!(s.is === 'DOWN_UP' && g.is === 'BELOW')) edges.push({ a: s.key, b: g.key });
    for (const j of starts) { const own = goals.find(g => g.at && far(g.at, j.at) < 1.5 && Math.abs(((g.at.h - j.at.h) % 360 + 540) % 360 - 180) < 8); for (const g of goals) edges.push({ a: j.key, b: g.key, isStay: g === own }); for (const s of stops) edges.push({ a: j.key, b: s.key }); of[j.id] = { stays: own?.key ?? null, direct: goals.length - (own ? 1 : 0), viaStandby: stops.filter(s => s.is === 'STANDBY').length * goals.length, viaBelow: stops.filter(s => s.is === 'DOWN_UP').length * places.length }; of[j.id].all = (own ? 1 : 0) + of[j.id].direct + of[j.id].viaStandby + of[j.id].viaBelow; }
  }
  // two spots on the same ground: never both taken
  const on = nodes.filter(n => n.at), clash = []; on.forEach((a, i) => { for (const b of on.slice(i + 1)) if (far(a.at, b.at) < 24 && gap(a.at, b.at) < 0.5) clash.push([a.key, b.key]); });
  return { nodes, edges, clash, jets: of };
}
/** Every option of one jet as a list of nodes, [jet, …stop, end]. */
export const waysOf = (g, id) => { const k = `jet ${id}`, from = (a) => g.edges.filter(e => e.a === a).map(e => e.b), is = Object.fromEntries(g.nodes.map(n => [n.key, n.is])); return from(k).flatMap(b => (is[b] === 'PLACE' || is[b] === 'BELOW' ? [[k, b]] : from(b).map(c => [k, b, c]))); };
