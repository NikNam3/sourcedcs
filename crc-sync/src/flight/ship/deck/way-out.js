'use strict';

// The ground a pilot needs to taxi from where the aircraft stands to the catapults in use (docs/adr/0235): no cold jet is parked on it, whatever that costs. Pure, and slow (a search for each).
//   keptWays(plan, setFor)              [{ f, r, h }] the ways from the spots kept for players, nothing else there
//   pilotWays(deck, setFor, stays)      the same from every pilot's aircraft, and from a kept spot whose own way is shut: round `stays` [{ f, r, h, type }], the cold jets that stay, where one
//                                       leads there; else as if they were not there, and those on it have to go
//                                       a helicopter taxis nowhere
//   waysOut(plan, setFor, from, others)   for each catapult in use the way there round all `others`, or null
//   wayOver(plan, setFor, from, to, others, isAnyHeading)   the way to one place, or null
//   Among them is the way of crc-sync's own tanker, which taxis by itself: from the first of those spots that is free, where DCS puts it, to the catapult DCS sends it to (plan.catapultOf), while
//   that is in use; from where it stands always. As DCS drives it where that was measured (plan.taxi), by its true outline: its wings folded, and open from where it swings in at the catapult
//   isOnWay(ways, p, type)              a cold jet parked at p would stand on one
// It rolls forwards only, on real curves, as wide as a Hornet with its wings open; that is wider than an F-14 with its wings swept back, as it taxies. While nobody is launched the way leads
// to the open deck beside the landing area.

const G = require('./geometry.js');
const C = require('./cells.js');
const { TYPES, typeOf } = require('./types.js');
const { circlesOf, isWithin, onWheels, isPointFree, ahead, turn } = require('./way-room.js');
const { search } = require('./way-search.js');
const { isNearer } = require('./outline.js');
const { catapultsUsed, isLaunchArea } = require('./catapult-area.js');

const TURN_M = 10;                    // of its middle: DCS's jets turn badly on the spot
const REACH_M = Object.freeze([5.1, 6.7, 5.1]); // of the circles of circlesOf: tail, wings, nose
const CLEAR_M = 1;                    // from everything
const AT_CATAPULT_M = 12, AT_SPOT_M = 3, NO_SPOT_M = 9, BY_START_M = 10, FAR_M = 22;
const FRONT_M = 24;                   // where no way leads anywhere so much before it stays clear all the same
const NEAR = Object.freeze({ m: 2, deg: 15 }), NEAR_OPEN = Object.freeze({ m: 8, deg: 180 }), NEAR_ANY = Object.freeze({ m: 2, deg: 180 });
const OPENS_M = 30; // so far from its catapult the tanker swings in; it opens its wings there at the earliest (docs/adr/0234)
const IS_TANKER = /^S-3B Tanker/, OFF_TRACK_M = 6; // so near its measured way it is on it
const POINTS_M = 1.5, MOST = 200;
const LANE_M = 13;                    // a jet that has landed taxis so far beside the landing area (keep-clear.js)
const PARKING = 4;                    // a metre over ground jets could be parked on counts as so many: a way there costs places

const at = ([f, r, h]) => ({ f, r, h });
const reachOf = (o) => (TYPES[o.type] ?? TYPES[typeOf(o.type)] ?? TYPES.F14).halfWidthM;

/** p => whether it has room there: beside what is near where it stands now, as much as it has now. */
function taxiRoom({ plan, from, to, others }) {
  const isOn = onWheels({ plan, from, to }), start = circlesOf(from), { island } = plan;
  const walls = island.flatMap(([f, r], i) => { const [x, y] = island[(i + 1) % island.length], n = Math.ceil(Math.hypot(x - f, y - r) / 2); return Array.from({ length: n }, (_, k) => ({ f: f + (x - f) * k / n, r: r + (y - r) * k / n, reach: 0 })); });
  const all = [...others.map(o => circlesOf(o).map(c => ({ ...c, reach: reachOf(o) }))), walls].flatMap((circles) => {
    const now = Math.min(...start.flatMap(s => circles.map(c => G.gap(s, c)))) - 0.1;
    return circles.map(c => ({ ...c, now: REACH_M.map(m => Math.min(m + c.reach + CLEAR_M, now)) }));
  });
  const { of } = C.cellsOf(plan), circle = () => FAR_M;
  return (p) => {
    const cell = of(p);
    if (cell < 0 || (!C.isInner(plan, cell) && !isOn(p))) return false;
    const near = C.nearOf(all, plan, cell, circle);
    if (!near.length) return true;
    const isStart = G.gap(from, p) < BY_START_M, mine = circlesOf(p);
    return near.every((n) => { const c = all[n]; return !isWithin(c, p, FAR_M) || mine.every((a, i) => !isWithin(a, c, isStart ? c.now[i] : REACH_M[i] + c.reach + CLEAR_M)); });
  };
}

const known = new Map(); // question as text -> points: a deck is asked about again and again while tows roll
const parking = new WeakMap(); // plan -> setFor -> cell -> whether jets could be parked there
function isParkingGround(plan, setFor, p) {
  if (!parking.has(plan)) parking.set(plan, {});
  const all = parking.get(plan)[setFor] ??= new Map(), { of, middleOf } = C.cellsOf(plan), key = of(p);
  if (!all.has(key)) {
    const { f, r } = middleOf(key), { landingArea: a } = plan, aside = r - a.r + (f - a.f) * Math.tan(a.deg * Math.PI / 180), isKeptClear = setFor !== 'LAUNCH' && aside > -a.halfWidth && aside < a.halfWidth + LANE_M;
    all.set(key, !isKeptClear && plan.areas[setFor].some(({ kind, outline }) => kind !== 'CLEAR' && G.isInside(outline, { f, r })) && !isLaunchArea(plan, setFor, { f, r }, 'FA18'));
  }
  return all.get(key);
}

function wayTo({ plan, setFor }, from, { to, near }, others) {
  const key = JSON.stringify([setFor, from, to, near.m, near.deg, others.map(o => [o.f, o.r, o.h, o.type])]);
  if (known.has(key)) return known.get(key);
  if (known.size >= MOST) known.delete(known.keys().next().value);
  const q = { plan, from, to, type: 'FA18', others, isShut: () => false };
  const taxi = { isRoom: taxiRoom(q), isFree: isPointFree(q), turnM: TURN_M, isForward: true, near };
  const steps = search(q, undefined, { ...taxi, priceOf: (p) => (isParkingGround(plan, setFor, p) ? PARKING : 1) }) ?? search(q, undefined, taxi);
  known.set(key, steps && steps.map(({ p }) => p));
  return known.get(key);
}

const goalsOf = (plan, setFor) => { const used = catapultsUsed(plan, setFor); return used.length ? used.map(no => ({ to: at(plan.catapults[no]), near: NEAR })) : [{ to: at(plan.open), near: NEAR_OPEN }]; };
const frontOf = (plan, from) => Array.from({ length: Math.ceil(FRONT_M / POINTS_M) }, (_, i) => ahead(from, i * POINTS_M)).filter(p => G.isOnDeck(plan, p));

/** One entry for each goal: the way there round `others`, or null. */
const waysOut = (plan, setFor, from, others) => goalsOf(plan, setFor).map(goal => wayTo({ plan, setFor }, from, goal, others));

/** The way from there to one place, round `others`, or null. */
const wayOver = (plan, setFor, from, to, others, isAnyHeading = false) => wayTo({ plan, setFor }, from, { to, near: isAnyHeading ? NEAR_ANY : NEAR }, others);

/** From one place to all goals it can get to: round `fixed` always, round `stays` too where that is possible. */
function waysFrom(plan, setFor, from, fixed, stays = []) {
  const round = stays.length ? waysOut(plan, setFor, from, [...fixed, ...stays]) : [], ways = goalsOf(plan, setFor).map((goal, i) => round[i] ?? wayTo({ plan, setFor }, from, goal, fixed)).filter(Boolean);
  return ways.length ? ways.flat() : frontOf(plan, from);
}

/** The measured way as points with a heading, the nose where it goes; at its end as the catapult lies. */
function trackOf(plan, spot) {
  const line = plan.taxi?.[spot];
  if (!line) return null;
  const last = plan.catapults[plan.catapultOf[spot]], out = [at(plan.spots[spot])];
  line.slice(1).forEach(([f, r], i) => {
    const [a, b] = line[i], long = Math.hypot(f - a, r - b), h = Math.atan2(r - b, f - a) * 180 / Math.PI, n = Math.ceil(long / POINTS_M), before = out.at(-1).h, by = turn(before, h);
    for (let k = 1; k <= n; k += 1) out.push({ f: a + (f - a) * k / n, r: b + (r - b) * k / n, h: before + by * k / n }); // it swings round on the way there
  });
  return [...out, at(last)];
}
/** From a spot, or where it stands, to the catapult DCS sends it to; [] where nobody knows. */
function tankerWay(plan, setFor, from, others) {
  const on = Object.keys(plan.taxi ?? {}).find(no => trackOf(plan, no).some(p => G.gap(p, from) < OFF_TRACK_M)), spot = on ?? G.spotAt(plan, from), no = plan.catapultOf[spot];
  if (no === undefined) return [];
  const to = at(plan.catapults[no]), way = trackOf(plan, spot) ?? wayTo({ plan, setFor }, from, { to, near: NEAR }, others) ?? [];
  return way.map(p => ({ ...p, by: G.gap(p, to) < OPENS_M ? 'S3_OPEN' : 'S3' }));
}

const kept = new WeakMap(); // plan -> setFor -> spot -> points
function keptBySpot(plan, setFor) {
  if (!kept.has(plan)) kept.set(plan, {});
  const used = catapultsUsed(plan, setFor), spots = plan.keep[setFor].map(no => ({ no, ...at(plan.spots[no]), type: 'FA18' }));
  return kept.get(plan)[setFor] ??= spots.map((s, i) => ({ s, points: waysFrom(plan, setFor, at(plan.spots[s.no]), spots.filter(o => o !== s)),
    tanker: used.includes(String(plan.catapultOf[s.no])) && i === 0 ? tankerWay(plan, setFor, at(plan.spots[s.no]), spots.filter(o => o !== s)) : [] }));
}
const keptWays = (plan, setFor) => keptBySpot(plan, setFor).flatMap(({ points, tanker }) => [...points, ...tanker]);

/** Whether a cold jet parked at p touches an aircraft on one of those points. */
function isOnWay(points, p, type) {
  const half = TYPES[type].halfWidthM + CLEAR_M, mine = circlesOf(p);
  return points.some(q => G.gap(q, p) < FAR_M && (q.by ? isNearer({ ...q, type: q.by }, { ...p, type }, CLEAR_M) : circlesOf(q).some((c, i) => mine.some(m => G.gap(c, m) < REACH_M[i] + half))));
}

function pilotWays(deck, setFor, stays) {
  const { plan, units } = deck, isGoing = (u) => Object.values(plan.catapults).some(c => G.gap(u, at(c)) < AT_CATAPULT_M);
  const here = units.filter(u => !isGoing(u) && TYPES[typeOf(u.type)]?.category !== 'Helicopters').map(u => ({ f: Math.round(u.f), r: Math.round(u.r), h: Math.round((u.h ?? 0) / 5) * 5, type: u.type, unit: u.unit })), byHand = stays.filter(s => s.isByHand), rest = stays.filter(s => !s.isByHand);
  const spots = keptBySpot(plan, setFor), isShut = ({ s, points }) => byHand.some(o => isOnWay(points, o, o.type)) || here.some(u => G.gap(u, s) > AT_SPOT_M && isOnWay(points, u, typeOf(u.type) ?? 'F14'));
  const isAtOpenSpot = (u) => !IS_TANKER.test(u.type) && spots.some(k => G.gap(k.s, u) < AT_SPOT_M && !isShut(k));
  const next = spots.find(k => !here.some(u => G.gap(k.s, u) < NO_SPOT_M)), itsNext = next && next !== spots[0] && catapultsUsed(plan, setFor).includes(String(plan.catapultOf[next.s.no])) // the first one is in keptWays
    ? tankerWay(plan, setFor, { f: next.s.f, r: next.s.r, h: next.s.h }, here) : [];
  const from = [...here.filter(u => !isAtOpenSpot(u)), ...spots.filter(k => isShut(k) && !here.some(u => G.gap(k.s, u) < AT_SPOT_M)).map(k => k.s)];
  return [...itsNext, ...from.flatMap((u) => {
    const others = [...here.filter(o => o !== u), ...byHand], its = IS_TANKER.test(u.type) ? tankerWay(plan, setFor, { f: u.f, r: u.r, h: u.h }, others) : [];
    return its.length ? its : waysFrom(plan, setFor, { f: u.f, r: u.r, h: u.h }, others, rest);
  })];
}

module.exports = { LANE_M, waysOut, wayOver, keptWays, pilotWays, isOnWay };
