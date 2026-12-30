'use strict';

// From which spot crc-sync's own tanker gets to a catapult, and whether it can from where it stands, as the cold jets stand (docs/adr/0233, 0234). It taxis by itself, and
// DCS sends it from each spot to one catapult: which one is chosen with the spot. Pure.
//   spotFor(world, ship, lookups, launch)   { hold }: the free spots before the one it is to be put on, which DCS must not take; null: none is right, DCS takes its own; undefined: not
//                                  known yet, ask again
//   toMove(world, ship, lookups, unit, launch)   as spotFor, for one that stands where DCS sends it to a catapult that does not launch while another does; null: it stays, and goes
//                                  where DCS sends it
//   isCatapultClear(world, ship, lookups, unit)   nothing stands in the area of the catapult DCS sends it to or is towed through it, no other pilot sits on it
//                                  and there is a way to it round those on deck: before that it is not started (once started nobody stops it)
//   catapultTrouble(world, ship, lookups, unit, launch)   null: it can, or it is not known yet; NO_CATAPULT: something stands in the area of the one DCS sends it to from its spot, or of each that may launch in the
//                                  window `launch`; NO_WAY: cold jets stand in every way to those that are free. Before that window it is null while the deck is not set for it yet (deck-late.js), or tows are under way or waiting
// Looking for a way that is not there takes up to half a second: one catapult is asked with each call, and none twice while nothing has moved.

const G = require('./geometry.js');
const R = require('./room.js');
const W = require('./way.js');
const { catapultNo } = require('../deck-use.js');
const { isRunning, lands } = require('../windows.js');
const { launchingCatapults } = require('../reads.js');
const { isInCatapultArea } = require('./catapult-area.js');

const TYPE = 'S3';
const MOST = 100;
const TAXI_CLEAR_M = 11; // an S-3 and a pilot's jet, wings folded, and a little room
const known = new Map(); // where it stands, where to, and the cold jets, as text -> whether there is a way

const metres = ({ f, r, h }) => [Math.round(f), Math.round(r), Math.round((h ?? 0) / 5) * 5];

function hasWay(deck, from, no) {
  const [f, r, h] = deck.plan.catapults[no], others = Object.values(deck.jets).filter(R.isCold).filter(j => j.state !== 'RIDING').map(j => ({ ...(j.state === 'STANDING' ? j.at : j.to), type: j.type }));
  const key = JSON.stringify([metres(from), no, others.map(o => [metres(o), o.type])]);
  return { key, is: known.get(key), look: () => W.findWay({ plan: deck.plan, from: { f: from.f, r: from.r, h: from.h ?? 0 }, to: { f, r, h }, type: TYPE, others, isShut: () => false, towed: [] }) !== null };
}

/** Those it could go from in that window: the ones that launch, else the ones that may; while others land only those clear of the landing area. */
function catapultsFor(world, ship, lookups, launch) {
  const now = isRunning(launch) ? launchingCatapults(world, ship, lookups) : [];
  return (now.length ? now : lookups.catapultsOf(ship).filter(id => !lands(launch) || lookups.isClearOfLandingArea(id) === true)).map(catapultNo);
}

/** DCS sends it from its spot to one catapult, whatever anybody chose; elsewhere on deck nobody knows. */
const itsCatapults = (deck, unit, others) => { const at = deck.units.find(u => u.unit === unit), no = at && deck.plan.catapultOf[G.spotAt(deck.plan, at)]; return no === undefined ? others : [String(no)]; };
const startOf = (deck, no) => ({ f: deck.plan.catapults[no][0], r: deck.plan.catapults[no][1] });
/** Metres from p to the line through `points` [[f, r], …]. */
const fromLine = (points, p) => Math.min(...points.slice(1).map(([f, r], i) => {
  const [a, b] = points[i], t = Math.min(1, Math.max(0, ((p.f - a) * (f - a) + (p.r - b) * (r - b)) / ((f - a) ** 2 + (r - b) ** 2 || 1)));
  return Math.hypot(p.f - a - t * (f - a), p.r - b - t * (r - b));
}));
/** A pilot stands on the way DCS drives it from there: from its spot that of the plan, elsewhere the straight line. */
function isWayTaken(deck, from, no, pilots) {
  const spot = G.spotAt(deck.plan, from), [f, r] = deck.plan.catapults[no];
  const way = deck.plan.taxi[spot] && String(deck.plan.catapultOf[spot]) === no ? deck.plan.taxi[spot] : [[from.f, from.r], [f, r]];
  return pilots.some(u => fromLine(way, u) < TAXI_CLEAR_M);
}
/** Nothing is in its area and nobody else sits on it. */
const isFree = (deck, no, unit) => R.onCatapult(deck, no).blocked.every(b => b.unit === unit) && !deck.units.some(u => u.unit !== unit && G.gap(u, startOf(deck, no)) < R.AT_CATAPULT_M);
const isCrossed = (deck, no) => Object.values(deck.jets).some(j => j.state === 'TOWED' && W.wayOf(j).flat().some(p => isInCatapultArea(deck.plan, p, no, j.type)));

function look(way) {
  if (known.size >= MOST) known.clear();
  known.set(way.key, way.look());
}

function spotFor(world, ship, lookups, launch) {
  const deck = R.deckOf(world, ship, lookups);
  if (!deck) return null;
  const may = catapultsFor(world, ship, lookups, launch), free = R.freeSpots(deck), poseOf = ([f, r, h]) => ({ f, r, h });
  for (const spot of free) {
    const no = String(deck.plan.catapultOf[spot]);
    if (!may.includes(no) || !isFree(deck, no, null)) continue;
    const way = hasWay(deck, poseOf(deck.plan.spots[spot]), no);
    if (way.is) return { hold: free.slice(0, free.indexOf(spot)).map(s => poseOf(deck.plan.spots[s])) };
    if (way.is === undefined) { look(way); return undefined; }
  }
  return null;
}

function toMove(world, ship, lookups, unit, launch) {
  const deck = R.deckOf(world, ship, lookups), launching = launchingCatapults(world, ship, lookups).map(catapultNo);
  if (!deck || !launching.length || itsCatapults(deck, unit, launching).some(no => launching.includes(no))) return null;
  return spotFor(world, ship, lookups, launch);
}

function isCatapultClear(world, ship, lookups, unit) {
  const deck = R.deckOf(world, ship, lookups);
  if (!deck) return true;
  const from = deck.units.find(u => u.unit === unit), pilots = deck.units.filter(u => u.unit !== unit);
  return itsCatapults(deck, unit, launchingCatapults(world, ship, lookups).map(catapultNo)).every((no) => {
    if (!isFree(deck, no, unit) || isCrossed(deck, no)) return false;
    return !from || G.gap(from, startOf(deck, no)) < 1 || !isWayTaken(deck, from, no, pilots);
  });
}

function catapultTrouble(world, ship, lookups, unit, launch) {
  const deck = R.deckOf(world, ship, lookups);
  if (!deck || (!isRunning(launch) && (deck.setFor !== launch.kind || Object.values(deck.jets).some(j => j.queue !== null || j.state === 'TOWED')))) return null;
  const free = itsCatapults(deck, unit, catapultsFor(world, ship, lookups, launch)).filter(no => isFree(deck, no, unit));
  if (!free.length) return 'NO_CATAPULT';
  const from = deck.units.find(u => u.unit === unit);
  if (!from || free.some(no => G.gap(from, { f: deck.plan.catapults[no][0], r: deck.plan.catapults[no][1] }) < 1)) return null;
  const ways = free.map(no => hasWay(deck, from, no));
  if (ways.some(w => w.is)) return null;
  const next = ways.find(w => w.is === undefined);
  if (!next) return 'NO_WAY';
  look(next);
  return null;
}

module.exports = { spotFor, toMove, catapultTrouble, isCatapultClear };
