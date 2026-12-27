'use strict';

// The last chance rows of a field (docs/adr/0221): beside a runway end, where fighters are armed and looked over, side by side with their noses in the
// takeoff direction. A fighter waits there for the runway, not at the hold line: it comes along the lane behind the row, turns into its slot, and once it may
// line up or take off goes straight ahead onto the taxiway and to the runway (human, 2026-12-27). One that landed is made safe there before it parks: off
// at the far end, through the place kept free, along the lane the other way, into the slot farthest from the runway. Pure.
// Pad in the field's file { runwayEnd, through, spots, laneM, aheadM, enterM, joinM }, metres in the row's own directions:
//   through  the parking place next to the runway, kept free: those that landed come in there
//   spots    the slots, nearest to the runway first, as DCS's parking places
//   laneM    the lane's middle behind the slots' places; aheadM  how far before its place one stops: where little is paved behind the row
//   enterM   the lane begins so far beyond the last slot; joinM  the taxiway ahead of the row

const { wayOver, routeOf } = require('./route.js');
const { alongLine, bearing, distance } = require('./geometry.js');

const NUMBERS = ['laneM', 'aheadM', 'enterM', 'joinM'];
const TAKEN_M = 14;

const isPad = (p, spots) => p !== null && typeof p === 'object' && typeof p.runwayEnd === 'string' && NUMBERS.every(k => Number.isFinite(p[k]) && p[k] >= 0 && p[k] <= 100)
  && Array.isArray(p.spots) && p.spots.length > 1 && [p.through, ...p.spots].every(id => spots.some(s => s.id === id && s.lastChance === true));

/** @returns {{ runwayEnd, slots: { id, x, y }[], u: { x, y }, laneM, aheadM, joinM, enterM }[]} `u` along the row, away from the runway */
function padsOf(pads, spots) {
  return pads.map(({ runwayEnd, through, spots: ids, laneM, aheadM, enterM, joinM }) => {
    const [first, last] = [through, ids.at(-1)].map(id => spots.find(s => s.id === id));
    const len = distance(first, last);
    const u = { x: (last.x - first.x) / len, y: (last.y - first.y) / len };
    return { runwayEnd, laneM, aheadM, joinM, enterM, u, through: first, slots: ids.map(id => spots.find(s => s.id === id)) };
  });
}

/** The takeoff direction as a unit vector: square to the row, the way the runway goes. */
function aheadOf(net, pad) {
  const r = net.runways.find(x => x.ends.some(e => e.end === pad.runwayEnd));
  const [near, far] = r.ends[0].end === pad.runwayEnd ? [r.a, r.b] : [r.b, r.a];
  const v = { x: -pad.u.y, y: pad.u.x };
  return (far.x - near.x) * v.x + (far.y - near.y) * v.y > 0 ? v : { x: -v.x, y: -v.y };
}

/** The slot nearest to the runway nobody has, the farthest for one that landed (`isIn`): not kept by another, nobody standing in it, and there is a way over it; or null. */
function freeSlot(net, runwayEnd, { places, kept, isReached, isIn = false }) {
  const slots = net.pads.find(p => p.runwayEnd === runwayEnd)?.slots ?? [];
  return (isIn ? slots.toReversed() : slots).find(s => !kept.includes(s.id) && !places.some(p => distance(p, s) < TAKEN_M) && isReached(s.id))?.id ?? null;
}

/**
 * The way to the runway end over a slot of its row, as route.js's, and `slotM`, where it waits. Null when there is none, or it is nearer to the runway already.
 * @param {{ from: { x, y, hdg: number|null }, runwayEnd: string, slot: number, via?: string[]|null }} q
 */
function routeOverSlot(net, { from, runwayEnd, slot, via = null }) {
  const pad = net.pads.find(p => p.runwayEnd === runwayEnd);
  const spot = pad?.slots.find(s => s.id === slot);
  if (!spot) return null;
  const { at, hdg } = measuresOf(net, pad);
  const enter = at(pad.slots.at(-1), -pad.laneM, pad.enterM);
  const wait = at(spot, pad.aheadM);
  const join = at(spot, pad.joinM);
  const there = wayOver(net, { from, to: { place: enter }, via });
  const out = wayOver(net, { from: { ...join, hdg }, to: { runwayEnd } });
  const direct = wayOver(net, { from, to: { runwayEnd } });
  if (!there || !out || !direct) return null;
  const left = (raw) => raw.slice(1).reduce((m, p, i) => m + distance(raw[i], p), 0);
  if (left(direct.raw) < left(out.raw) + pad.joinM + pad.laneM) return null;
  return withSlot(net, pad, [...there.raw, at(spot, -pad.laneM)], wait, out, there.via);
}

/** Places by the row's own directions, and where its noses point. */
function measuresOf(net, pad) {
  const ahead = aheadOf(net, pad);
  return { hdg: bearing({ x: 0, y: 0 }, ahead), at: (from, aheadM, awayM = 0) => ({ x: from.x + ahead.x * aheadM + pad.u.x * awayM, y: from.y + ahead.y * aheadM + pad.u.y * awayM }) };
}

function withSlot(net, pad, before, wait, out, via) {
  const route = routeOf(net, [...before, wait, ...out.raw], { endRunway: out.endRunway, via });
  // the lane passes the slot too: the last place on the way that is near it
  const after = route.lengthM - routeOf(net, [wait, ...out.raw], out).lengthM;
  return { ...route, slotM: alongLine(route.points, wait, Math.max(0, after - pad.laneM)).atM };
}

/**
 * The way of one that landed over a slot to its parking place, the same shape. Null when there is none without crossing a runway first.
 * @param {{ from: { x, y, hdg: number|null }, runwayEnd: string, slot: number, spot: number, via?: string[]|null }} q `runwayEnd` the row's; `via` from the slot on
 */
function routeInOverSlot(net, { from, runwayEnd, slot, spot: parking, via = null }) {
  const pad = net.pads.find(p => p.runwayEnd === runwayEnd);
  const spot = pad?.slots.find(s => s.id === slot);
  if (!spot) return null;
  const { at, hdg } = measuresOf(net, pad);
  const there = wayOver(net, { from, to: { place: at(pad.through, pad.joinM) } });
  const out = wayOver(net, { from: { ...at(spot, pad.joinM), hdg }, to: { spot: parking }, via });
  if (!there || !out) return null;
  const way = withSlot(net, pad, [...there.raw, at(pad.through, -pad.laneM), at(spot, -pad.laneM)], at(spot, pad.aheadM), out, out.via);
  return way.holds.some(h => h.atM < way.slotM) ? null : way;
}

module.exports = { isPad, padsOf, freeSlot, routeOverSlot, routeInOverSlot };
