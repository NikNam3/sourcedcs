'use strict';

// Whether crc-sync's own tanker, standing on deck, can get to a catapult as the cold jets stand (docs/adr/0233). It taxis by itself, so this only warns. Pure.
//   catapultFor(world, ship, lookups, unit, canChoose)   { no }: the catapult it goes to, nothing stands in its area or is towed through it; null: none, and it is not started. DCS sends it to one by its
//                                  spot (`plan.catapultOf`). With `canChoose` that one only while it launches, else another that does and that it has a way to. no: null, nobody knows which
//   catapultTrouble(world, ship, lookups, unit, launch, canChoose)   null: it can, or it is not known yet; NO_CATAPULT: something stands in the area of the one DCS sends it to from its spot, or with `canChoose` of each that may launch in the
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
const known = new Map(); // where it stands, where to, and the cold jets, as text -> whether there is a way

const metres = ({ f, r, h }) => [Math.round(f), Math.round(r), Math.round((h ?? 0) / 5) * 5];

function hasWay(deck, from, no) {
  const [f, r, h] = deck.plan.catapults[no], others = Object.values(deck.jets).filter(R.isCold).filter(j => j.state !== 'RIDING').map(j => ({ ...(j.state === 'STANDING' ? j.at : j.to), type: j.type }));
  const key = JSON.stringify([metres(from), no, others.map(o => [metres(o), o.type])]);
  return { key, is: known.get(key), look: () => W.findWay({ plan: deck.plan, from: { f: from.f, r: from.r, h: from.h ?? 0 }, to: { f, r, h }, type: TYPE, others, isShut: () => false, towed: [] }) !== null };
}

function look(way) {
  if (known.size >= MOST) known.clear();
  known.set(way.key, way.look());
  return known.get(way.key);
}

/** Those it could go from in that window: the ones that launch, else the ones that may; while others land only those clear of the landing area. */
function catapultsFor(world, ship, lookups, launch) {
  const now = isRunning(launch) ? launchingCatapults(world, ship, lookups) : [];
  return (now.length ? now : lookups.catapultsOf(ship).filter(id => !lands(launch) || lookups.isClearOfLandingArea(id) === true)).map(catapultNo);
}

/** DCS sends it from its spot to one catapult, whatever anybody chose; elsewhere on deck nobody knows. */
const itsCatapults = (deck, unit, others) => { const at = deck.units.find(u => u.unit === unit), no = at && deck.plan.catapultOf[G.spotAt(deck.plan, at)]; return no === undefined ? others : [String(no)]; };
const isFree = (deck, no, unit) => R.onCatapult(deck, no).blocked.every(b => b.unit === unit);
const isCrossed = (deck, no) => Object.values(deck.jets).some(j => j.state === 'TOWED' && W.wayOf(j).flat().some(p => isInCatapultArea(deck.plan, p, no, j.type)));

function catapultFor(world, ship, lookups, unit, canChoose) {
  const deck = R.deckOf(world, ship, lookups);
  if (!deck) return { no: null };
  const launching = launchingCatapults(world, ship, lookups).map(catapultNo), its = itsCatapults(deck, unit, launching);
  const isClear = (no) => isFree(deck, no, unit) && !isCrossed(deck, no);
  if (!canChoose) return its.every(isClear) ? { no: null } : null;
  const own = its.find(no => launching.includes(no) && isClear(no));
  if (own !== undefined) return { no: own };
  const from = deck.units.find(u => u.unit === unit);
  for (const no of from ? launching.filter(isClear) : []) {
    const way = hasWay(deck, from, no);
    if (way.is === undefined) return look(way) ? { no } : null; // one look with each call
    if (way.is) return { no };
  }
  return null;
}

function catapultTrouble(world, ship, lookups, unit, launch, canChoose = false) {
  const deck = R.deckOf(world, ship, lookups);
  if (!deck || (!isRunning(launch) && (deck.setFor !== launch.kind || Object.values(deck.jets).some(j => j.queue !== null || j.state === 'TOWED')))) return null;
  const may = catapultsFor(world, ship, lookups, launch);
  const free = (canChoose ? may : itsCatapults(deck, unit, may)).filter(no => isFree(deck, no, unit));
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

module.exports = { catapultTrouble, catapultFor };
