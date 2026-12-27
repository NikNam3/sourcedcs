'use strict';

// The way of an aircraft over a field's taxiways (docs/adr/0221), from where it is to a runway end or a parking place, over the taxiways
// it was given or the shortest. Pure.
//   - given taxiways are followed in that order, each of them; lines without a name between them are free, and so is another taxiway that leads
//     from where it is to the first of them, at BEFORE times its length. No such way: null
//   - never back on itself, and not round a corner no aircraft gets round (SHARP_DEG); a corner without a drawn curve costs CORNER_M
//   - a runway is crossed only straight, and it costs CROSSING_M: a longer way round is better than that. Along a runway nobody taxis
//   - a line without a name costs LANE times its length: aprons and shelters' lanes are for the first and the last bit
//   - holds: where the way comes within HOLD_M of a runway's middle, that runway is ahead: `{ ends, atM, toM }`, `toM` where it is clear of
//     it again (3-7-2 c: every runway it crosses is one to hold short of). The last one of a way to a runway end is that runway, `toM` null
//   - taxiways given whose last one meets that runway farther down: it taxis back along it (back-taxi), turns round at the end and lines up
//   - a way to a runway end leads on to the middle of the runway and LINE_UP_M down it: how far it may go is the controller's word

const { straightOut, isBehind } = require('./straight-out.js');
const { simpler, distance, bearing, turnBetween, nearestOn, onRunwayLine, rounded, lengths, pointAt, toLatLon } = require('./geometry.js');

const HOLD_M = 90;       // the hold lines of the fields we have are 82 to 91 m from the middle
const NEAR_END_M = 200;  // a taxiway this near to the end is one for a full-length departure
const PAST_END_M = 150;
const LINE_UP_M = 60;
const TURN_RADIUS_M = 16;   // round on the runway: beside its middle by that, back on the other side
const LINED_UP_M = 38;      // after turning round it stands so far down the runway, where DCS lines its aircraft up too (39 m, 2026-12-27)
const TURN_BEFORE_M = 50;   // from the end of the turn to where it stands lined up
const STEEP_DEG = 45;       // a line over a runway at less than that to it is not one straight across
const SHARP_DEG = 135;
const CORNER_DEG = 60;
const CORNER_M = 60;
const CROSSING_M = 400;
const LANE = 1.6;
const ANY = 'ANY'; // runway: the taxiways given may lead onto one
const BEFORE = 3;
const RADIUS_M = 18;
const SIMPLER_M = 1.5;
const BESIDE_LINE_M = 15; // a parking place so near its taxi line lies along it
const JOIN_M = 250;      // a place farther from every line has no way
const WRONG_WAY_DEG = 110;

/** The runway a point is on, or null. */
const runwayUnder = (net, p) => net.runways.find((r) => {
  const { along, across, len } = onRunwayLine(r, p);
  return across < r.widthM / 2 + 3 && along > -PAST_END_M && along < len + PAST_END_M;
}) ?? null;

/** The nearest point of the network to a place, on which edge: `{ a, b, name, x, y, m }`; not one on a runway. */
function joinAt(net, place) {
  let best = null;
  net.edges.forEach((list, a) => {
    for (const { to, name } of list) {
      if (to < a) continue;
      const near = nearestOn(place, net.nodes[a], net.nodes[to]);
      if (near.m <= JOIN_M && (!best || near.m < best.m) && !runwayUnder(net, near)) best = { a, b: to, name, x: near.x, y: near.y, m: near.m };
    }
  });
  return best;
}

/** Least first. */
function createQueue() {
  const heap = [];
  const swap = (i, j) => { [heap[i], heap[j]] = [heap[j], heap[i]]; };
  return {
    push(item) {
      let i = heap.push(item) - 1;
      while (i > 0 && heap[(i - 1) >> 1].cost > heap[i].cost) { swap(i, (i - 1) >> 1); i = (i - 1) >> 1; }
    },
    pop() {
      if (heap.length < 2) return heap.pop();
      const top = heap[0];
      heap[0] = heap.pop();
      for (let i = 0; ;) {
        const least = [2 * i + 1, 2 * i + 2].filter(k => k < heap.length).reduce((m, k) => (heap[k].cost < heap[m].cost ? k : m), i);
        if (least === i) return top;
        swap(i, least);
        i = least;
      }
    },
  };
}

/** What going on from `s` over an edge costs, or null where it does not go. */
function stepCost(net, s, edge, { via, endRunway }) {
  const [from, to] = [s.node === null ? s : net.nodes[s.node], net.nodes[edge.to]];
  const turn = s.dir === null ? 0 : turnBetween(s.dir, bearing(from, to));
  if (turn > (s.isFirst ? WRONG_WAY_DEG : SHARP_DEG)) return null;
  const isOther = edge.name !== null && via !== null && via[s.k] !== edge.name;
  const isBefore = isOther && s.k < 0 && via[0] !== edge.name;
  if (isOther && !isBefore && via[s.k + 1] !== edge.name) return null;
  const k = isOther && !isBefore ? s.k + 1 : s.k;
  const under = runwayUnder(net, to);
  const isOnTheWayThere = via !== null && s.k < 0 && k < 0; // the first of those given is not reached: a lane stays dearer than a taxiway
  const cost = edge.m * (isOnTheWayThere ? BEFORE : 1) * (edge.name === null ? LANE : 1) + (turn > CORNER_DEG ? CORNER_M : 0);
  if (under) return under === endRunway || endRunway === ANY ? { cost, k } : null; // only onto the runway it is to depart from
  const isCrossing = net.runways.some(r => crosses(r, from, to));
  return { cost: cost + (isCrossing ? CROSSING_M : 0), k };
}

function crosses(r, a, b) {
  const side = (p) => (r.b.x - r.a.x) * (p.y - r.a.y) - (r.b.y - r.a.y) * (p.x - r.a.x);
  const { along, len } = onRunwayLine(r, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  return side(a) * side(b) < 0 && along > -PAST_END_M && along < len + PAST_END_M;
}

/** The nodes of the cheapest way from `start` to a state `isThere(state)` accepts, or null. */
function search(net, start, isThere, q) {
  const queue = createQueue();
  const done = new Set();
  for (const s of start) queue.push(s);
  for (let s = queue.pop(); s; s = queue.pop()) {
    const key = `${s.prev}:${s.node}:${s.k}`;
    if (done.has(key)) continue;
    done.add(key);
    if (isThere(s)) {
      const nodes = [];
      for (let at = s; at; at = at.before) nodes.unshift(at.node);
      return { nodes, k: s.k };
    }
    if (runwayUnder(net, net.nodes[s.node])) { if (!q.endRunway) continue; }
    for (const edge of net.edges[s.node]) {
      if (edge.to === s.prev) continue;
      const step = stepCost(net, s, edge, q);
      if (step) queue.push({ node: edge.to, prev: s.node, k: step.k, cost: s.cost + step.cost, dir: bearing(net.nodes[s.node], net.nodes[edge.to]), before: s, isFirst: false });
    }
  }
  return null;
}

/** The names of the taxiways a way leads over, in order. */
function namesOver(net, nodes) {
  const names = [];
  for (let i = 1; i < nodes.length; i += 1) {
    const { name } = net.edges[nodes[i - 1]].find(e => e.to === nodes[i]);
    if (name !== null && names.at(-1) !== name) names.push(name);
  }
  return names;
}

/** Where the way comes near a runway and leaves it again (see the head). */
function holdsOn(net, points, endRunway) {
  const at = lengths(points);
  const holds = [];
  for (const r of net.runways) {
    let open = null;
    const isNear = (p) => { const { along, across, len } = onRunwayLine(r, p); return across < HOLD_M && along > -PAST_END_M && along < len + PAST_END_M; };
    for (let m = 0; m <= at.at(-1); m += 2) {
      const i = Math.max(1, at.findIndex(v => v >= m));
      const t = at[i] === at[i - 1] ? 0 : (m - at[i - 1]) / (at[i] - at[i - 1]);
      const p = { x: points[i - 1].x + (points[i].x - points[i - 1].x) * t, y: points[i - 1].y + (points[i].y - points[i - 1].y) * t };
      if (isNear(p) && open === null) open = m;
      if (!isNear(p) && open !== null) { holds.push({ ends: r.ends.map(e => e.end), atM: open, toM: m, over: r }); open = null; }
    }
    if (open !== null) holds.push({ ends: r.ends.map(e => e.end), atM: open, toM: null, over: r });
  }
  // beside the runway without crossing or entering it is no hold; neither is the one it stands beside already
  const isOnIt = (h) => points.some((p, i) => at[i] >= h.atM && (h.toM === null || at[i] <= h.toM) && onRunwayLine(h.over, p).across < h.over.widthM / 2)
    || points.some((p, i) => i > 0 && at[i] > h.atM && at[i - 1] < (h.toM ?? Infinity) && crosses(h.over, points[i - 1], p));
  return holds.filter(h => (h.over === endRunway && h.toM === null) || (h.atM > 0 && isOnIt(h))).sort((a, b) => a.atM - b.atM)
    .map(({ over, ...h }) => h);
}

/** Straight over a runway: what the map draws on it between its two sides (curves onto its middle) is left out. */
function straightOver(net, nodes) {
  const out = [];
  for (let i = 0; i < nodes.length; i += 1) {
    const r = i > 0 && runwayUnder(net, nodes[i]);
    let after = i;
    while (r && after < nodes.length && runwayUnder(net, nodes[after]) === r) after += 1;
    const [a, b] = [nodes[i - 1], nodes[after]];
    const turn = r && b && crosses(r, a, b) ? turnBetween(bearing(a, b), bearing(r.a, r.b)) : 0;
    if (Math.min(turn, 180 - turn) >= STEEP_DEG) i = after;
    out.push(nodes[i]);
  }
  return out;
}

/** Back along the runway from `node` on its middle to the end `near`, round, and lined up there. */
function backTaxi(node, near, far, lineUpM) {
  const len = distance(near, far);
  const u = { x: (far.x - near.x) / len, y: (far.y - near.y) / len };
  const at = (along, side) => ({ x: near.x + u.x * along + u.y * side, y: near.y + u.y * along - u.x * side });
  const from = (node.x - near.x) * u.x + (node.y - near.y) * u.y;
  const turnAt = lineUpM - TURN_BEFORE_M;
  const round = Array.from({ length: 13 }, (_, i) => i * Math.PI / 12).map(a => at(turnAt - TURN_RADIUS_M * Math.sin(a), TURN_RADIUS_M * Math.cos(a)));
  return [at(from - 60, TURN_RADIUS_M), ...round, at(turnAt + TURN_BEFORE_M * 0.7, 0), at(lineUpM, 0)];
}

/** How far along the way it is clear of the runway it starts beside: one that has landed stops there and waits for its taxi clearance (AIM 4-3-20). */
function clearOn(net, points) {
  const lengthM = lengths(points).at(-1);
  const isClear = (p) => net.runways.every((r) => { const { along, across, len } = onRunwayLine(r, p); return across >= HOLD_M || along < -PAST_END_M || along > len + PAST_END_M; });
  for (let m = 0; m < lengthM; m += 2) if (isClear(pointAt(points, m))) return m;
  return lengthM;
}

/**
 * @param {object} net network.js's
 * @param {{ from: { lat?, lon?, x, y, hdg: number|null }, to: { runwayEnd: string }|{ spot: number }, via?: string[]|null }} q `hdg` degrees true
 *   where it rolls or points, null for one in its parking place, whose `nose` is where it points, if that is known
 * @returns {{ points: { lat, lon, x, y }[], lengthM: number, toRunway: boolean, clearM: number, via: string[], holds: { ends: string[], atM: number, toM: number|null }[] }|null}
 */
function routeOver(net, q) {
  const way = wayOver(net, q);
  return way && routeOf(net, way.raw, way);
}

/** A way as aircraft drive it, from its corners. */
function routeOf(net, raw, { endRunway, via }) {
  // points close together leave a corner no room to be round
  const points = rounded(simpler(raw.filter((p, i) => i === 0 || distance(p, raw[i - 1]) > 0.5), SIMPLER_M), RADIUS_M).map(({ x, y }) => ({ x, y, ...toLatLon(net.origin, { x, y }) }));
  return { points, lengthM: lengths(points).at(-1), toRunway: endRunway !== null, clearM: clearOn(net, points), via, holds: holdsOn(net, points, endRunway) };
}

/** The corners of routeOver's way, or null; `to` may be `{ place: { x, y } }` beside a taxiway too. */
function wayOver(net, { from, to, via = null }) {
  const start = joinAt(net, from);
  if (!start) return null;
  const endRunway = to.runwayEnd ? net.runways.find(r => r.ends.some(e => e.end === to.runwayEnd)) ?? null : null;
  const spot = to.runwayEnd ? null : to.place ?? net.spots.find(s => s.id === to.spot) ?? null;
  const goal = spot && joinAt(net, spot);
  if (to.runwayEnd ? !endRunway : !goal) return null;

  // a place on the same piece of taxiway, ahead of it: straight on
  const isSamePiece = to.place && start.a === goal.a && start.b === goal.b && via === null;
  if (isSamePiece && (from.hdg === null || turnBetween(from.hdg, bearing(start, goal)) < CORNER_DEG)) {
    return { raw: [from, start, goal, spot].map(({ x, y }) => ({ x, y })), endRunway: null, via: start.name === null ? [] : [start.name] };
  }

  const isNamed = start.name !== null && via !== null;
  const k0 = isNamed && via[0] === start.name ? 0 : -1;
  const first = [start.a, start.b].map((node) => {
    const dir = distance(start, net.nodes[node]) < 0.5 ? from.hdg : bearing(start, net.nodes[node]);
    return { node, prev: node === start.a ? start.b : start.a, k: k0, cost: distance(start, net.nodes[node]), dir, before: null, isFirst: true };
  }).filter(s => from.hdg === null || s.dir === null || turnBetween(from.hdg, s.dir) <= WRONG_WAY_DEG);
  // beside the line, not across it: not the way its tail points, where there is another
  const nose = from.hdg === null ? from.nose ?? null : null;
  const isBeside = nose !== null && distance(from, start) < BESIDE_LINE_M;
  const ahead = first.filter(s => !isBeside || s.dir === null || !isBehind(nose, s.dir));

  const isAtEnd = (s) => {
    const end = endRunway.ends.find(e => e.end === to.runwayEnd);
    const { along, across, len } = onRunwayLine(endRunway, net.nodes[s.node]);
    const fromEnd = end === endRunway.ends[0] ? along : len - along;
    return across < 8 && fromEnd > -PAST_END_M && fromEnd < NEAR_END_M;
  };
  const isAtSpot = (s) => (s.node === goal.a && s.prev !== goal.b) || (s.node === goal.b && s.prev !== goal.a);
  const isAll = (s) => via === null || s.k === via.length - 1;
  const isOnMiddle = (s) => onRunwayLine(endRunway, net.nodes[s.node]).across < 8 && runwayUnder(net, net.nodes[s.node]) === endRunway;
  const goesTo = (s) => isAll(s) && (endRunway ? isAtEnd(s) : isAtSpot(s));
  const straight = search(net, ahead, goesTo, { via, endRunway }) ?? (ahead.length < first.length ? search(net, first, goesTo, { via, endRunway }) : null);
  const found = straight ?? (endRunway && via ? search(net, first, s => isAll(s) && isOnMiddle(s), { via, endRunway }) : null);
  if (!found) return null;

  const tail = [];
  if (endRunway) {
    const [near, far] = to.runwayEnd === endRunway.ends[0].end ? [endRunway.a, endRunway.b] : [endRunway.b, endRunway.a];
    const last = straight ? nearestOn(net.nodes[found.nodes.at(-1)], near, far) : null;
    const len = distance(near, far);
    if (last) tail.push({ x: last.x + (far.x - near.x) / len * LINE_UP_M, y: last.y + (far.y - near.y) / len * LINE_UP_M });
    else tail.push(...backTaxi(net.nodes[found.nodes.at(-1)], near, far, LINED_UP_M));
  } else tail.push({ x: goal.x, y: goal.y }, { x: spot.x, y: spot.y });
  const raw = [{ x: from.x, y: from.y }, { x: start.x, y: start.y }, ...straightOver(net, found.nodes.map(i => net.nodes[i])), ...tail];
  return { raw: nose === null ? raw : straightOut(raw, nose), endRunway, via: namesOver(net, found.nodes) };
}

/** Whether the taxiways can be followed in that order from there, and lead on to `to` (routeOver's) where that is known. */
function isWay(net, from, via, to = null) {
  if (!via?.length) return true;
  if (to) return routeOver(net, { from, to, via }) !== null;
  const start = joinAt(net, from);
  if (!start || !via.every(name => net.names.includes(name))) return false;
  const first = [[start.a, start.b], [start.b, start.a]].map(([node, prev]) => ({ node, prev, k: via[0] === start.name ? 0 : -1,
    cost: distance(start, net.nodes[node]), dir: distance(start, net.nodes[node]) < 0.5 ? null : bearing(start, net.nodes[node]), before: null, isFirst: true }));
  return search(net, first, s => s.k === via.length - 1, { via, endRunway: ANY }) !== null;
}

module.exports = { routeOver, wayOver, routeOf, isWay, joinAt };
