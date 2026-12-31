'use strict';

// Whether a cold jet may stay where it stands as the deck is set (docs/adr/0235, 0239). Pure. Where they are to go is the planner's (respot/settle.js).
//   inWay(deck)              [side] those that have to leave where they stand: nobody may be parked there now
//   isOverAway(deck, jet)    it stands over an elevator that is not up: that one cannot come back
//   waysNow(deck, side)      those pilots taxi, round all that stay (way-out.js)

const G = require('./geometry.js');
const R = require('./room.js');
const { standsOverAny } = require('./opening.js');
const { pilotWays } = require('./way-out.js');
const { goesNow } = require('./respot/settle.js');

const FULL = 25;        // aircraft and spots kept: beyond that a deck works worse (ADR 0232)

const isOverAway = (deck, { type, ...jet }) => standsOverAny(deck, { ...R.goalOf(jet), type });
function inWay(deck) {
  const idle = Object.keys(deck.jets).filter(s => !deck.jets[s].isByHand && R.isIdle(deck.jets[s])), goes = new Set(goesNow(deck, deck.setFor));
  return idle.filter(s => isOverAway(deck, deck.jets[s]) || (goes.has(s) && (!deck.jets[s].isLanded || G.isInLandingArea(deck.plan, deck.jets[s].at))));
}

const staying = ({ jets }, except) => Object.entries(jets).filter(([s, j]) => s !== except && R.isCold(j) && !j.isBelow && (j.queue === null || (j.isByHand && j.to))).map(([, j]) => ({ ...R.goalOf(j), type: j.type, isByHand: j.isByHand }));
const waysNow = (deck, side = null) => pilotWays(deck, deck.setFor, staying(deck, side));

module.exports = { inWay, isOverAway, waysNow, FULL };
