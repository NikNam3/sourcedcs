'use strict';

// The last chance rows of a field (docs/adr/0221): beside a runway end, where fighters are armed and looked over, side by side with their noses in the
// takeoff direction. A fighter waits there for the runway, not at the hold line: it comes along the lane behind the row, turns into its slot, and once it may
// line up or take off goes straight ahead onto the taxiway and to the runway (human, 2026-12-27). Pure.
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
    return { runwayEnd, laneM, aheadM, joinM, enterM, u, slots: ids.map(id => spots.find(s => s.id === id)) };
  });
}

/** The takeoff direction as a unit vector: square to the row, the way the runway goes. */
function aheadOf(net, pad) {
  const r = net.runways.find(x => x.ends.some(e => e.end === pad.runwayEnd));
  const [near, far] = r.ends[0].end === pad.runwayEnd ? [r.a, r.b] : [r.b, r.a];
  const v = { x: -pad.u.y, y: pad.u.x };
  return (far.x - near.x) * v.x + (far.y - near.y) * v.y > 0 ? v : { x: -v.x, y: -v.y };
}

/** The slot nearest to the runway nobody has: not kept by another, nobody standing in it, and there is a way over it; or null. */
function freeSlot(net, runwayEnd, { places, kept, isReached }) {
  const pad = net.pads.find(p => p.runwayEnd === runwayEnd);
  return pad?.slots.find(s => !kept.includes(s.id) && !places.some(p => distance(p, s) < TAKEN_M) && isReached(s.id))?.id ?? null;
}

/**
 * The way to the runway end over a slot of its row, as route.js's, and `slotM`, where it waits. Null when there is none, or it is nearer to the runway already.
 * @param {{ from: { x, y, hdg: number|null }, runwayEnd: string, slot: number, via?: string[]|null }} q
 */
function routeOverSlot(net, { from, runwayEnd, slot, via = null }) {
  const pad = net.pads.find(p => p.runwayEnd === runwayEnd);
  const spot = pad?.slots.find(s => s.id === slot);
  if (!spot) return null;
  const ahead = aheadOf(net, pad);
  const at = (from0, aheadM, awayM = 0) => ({ x: from0.x + ahead.x * aheadM + pad.u.x * awayM, y: from0.y + ahead.y * aheadM + pad.u.y * awayM });
  const enter = at(pad.slots.at(-1), -pad.laneM, pad.enterM);
  const wait = at(spot, pad.aheadM);
  const join = at(spot, pad.joinM);
  const hdg = bearing({ x: 0, y: 0 }, ahead);
  const there = wayOver(net, { from, to: { place: enter }, via });
  const out = wayOver(net, { from: { ...join, hdg }, to: { runwayEnd } });
  const direct = wayOver(net, { from, to: { runwayEnd } });
  if (!there || !out || !direct) return null;
  const left = (raw) => raw.slice(1).reduce((m, p, i) => m + distance(raw[i], p), 0);
  if (left(direct.raw) < left(out.raw) + pad.joinM + pad.laneM) return null;
  const raw = [...there.raw, at(spot, -pad.laneM), wait, ...out.raw];
  const route = routeOf(net, raw, { endRunway: out.endRunway, via: there.via });
  // the lane passes the slot too: the last place on the way that is near it
  const after = route.lengthM - routeOf(net, [wait, ...out.raw], out).lengthM;
  return { ...route, slotM: alongLine(route.points, wait, Math.max(0, after - pad.laneM)).atM };
}

module.exports = { isPad, padsOf, freeSlot, routeOverSlot };
