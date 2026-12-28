'use strict';

// Whether crc-sync's own tanker, standing on deck, can get to a catapult as the cold jets stand (docs/adr/0233). It taxis by itself, so this only warns. Pure.
//   catapultTrouble(world, ship, lookups, unit, launch)   null: it can, or it is not known yet; NO_CATAPULT: something stands on each that may launch in the
//                                  window `launch`; NO_WAY: cold jets stand in every way to those that are free. While tows are under way or waiting before that window it is null
// Looking for a way that is not there takes up to half a second: one catapult is asked with each call, and none twice while nothing has moved.

const G = require('./geometry.js');
const R = require('./room.js');
const W = require('./way.js');
const { catapultNo } = require('../deck-use.js');
const { isRunning, lands } = require('../windows.js');
const { launchingCatapults } = require('../reads.js');

const TYPE = 'S3';
const MOST = 100;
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

function catapultTrouble(world, ship, lookups, unit, launch) {
  const deck = R.deckOf(world, ship, lookups);
  if (!deck || (!isRunning(launch) && Object.values(deck.jets).some(j => j.queue !== null || j.state === 'TOWED'))) return null;
  const free = catapultsFor(world, ship, lookups, launch).filter(no => R.onCatapult(deck, no).blocked.every(b => b.unit === unit));
  if (!free.length) return 'NO_CATAPULT';
  const from = deck.units.find(u => u.unit === unit);
  if (!from || free.some(no => G.gap(from, { f: deck.plan.catapults[no][0], r: deck.plan.catapults[no][1] }) < 1)) return null;
  const ways = free.map(no => hasWay(deck, from, no));
  if (ways.some(w => w.is)) return null;
  const next = ways.find(w => w.is === undefined);
  if (!next) return 'NO_WAY';
  if (known.size >= MOST) known.clear();
  known.set(next.key, next.look());
  return null;
}

module.exports = { catapultTrouble };
