'use strict';

// When the rescue helicopter is put on deck, flies, and goes home, by the ship's windows (docs/adr/0230). Pure.
//   timesOf(windows, now) -> { isRunning, inMs }     whether a window runs, and how long until the next one: Infinity without any, below 0 when it is late
//   isPutDue(times)                 on deck with it: early enough to be up, and to be gone before players appear on its spot
//   isWanted(times)                 there is something to be up for, or to wait on deck for
//   staysUp(times, { fuelLb, isGoing })     `fuelLb` null while nobody knows it; `isGoing`: it was sent home already

const { MINUTE_MS } = require('../../../flight/ship/limits.js');
const { isAhead, isRunning } = require('../../../flight/ship/windows.js');
const { RESCUE } = require('../../../ship/rescue/tuning.js');

const PUT_MS = 35 * MINUTE_MS;    // players appear 28 minutes before a launch (deck plan's spots 7 and 8 are under it)
const LATEST_MS = 8 * MINUTE_MS;  // later than that it would not be up in time
const BETWEEN_MS = 50 * MINUTE_MS; // to land, clear the deck and be put there again in time takes as long
const NEAR_MS = 15 * MINUTE_MS;   // it does not land any more

function timesOf(windows, now) {
  return { isRunning: windows.some(isRunning), inMs: Math.min(Infinity, ...windows.filter(isAhead).map(w => w.startAt - now)) };
}

const isPutDue = ({ isRunning: runs, inMs }) => !runs && inMs >= LATEST_MS && inMs <= PUT_MS;
const isWanted = ({ isRunning: runs, inMs }) => runs || inMs <= BETWEEN_MS;

function staysUp({ isRunning: runs, inMs }, { fuelLb, isGoing }) {
  if (fuelLb !== null && fuelLb <= RESCUE.dryLb) return false;
  if (runs) return true;
  const isLow = fuelLb !== null && fuelLb <= RESCUE.lowLb;
  return inMs <= (isLow || isGoing ? NEAR_MS : BETWEEN_MS);
}

module.exports = { timesOf, isPutDue, isWanted, staysUp };
