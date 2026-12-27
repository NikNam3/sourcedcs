'use strict';

// What time and the ship's own motion do to her air plan and her deck (state page machines W, D, Y): the world inputs due now.
// Pure; the world feed asks once a second and again after each one it sent (world-feed/ticker.js), so an input here is made
// for the world as it stands and is never refused. In order, for each ship:
//   LOST                  every window is dropped (C7)
//   an hour late          a window still not open is dropped
//   TURNING or LOST       the landing area closes, every catapult is shut (C6). Motion not measured (null) closes nothing: after a
//                         restart nobody knows yet. Nor does STEADYING: out of the wind limits the Air Boss decides (C5)
//   lock                  a recovery starts within 20 minutes (W3)
//   finish, done          its time is over: CLOSING while a jet is on its way down, else DONE (W7, W9, W10)
//   open                  its start has come, she is STEADY and no other window runs (W5, W6)
//   close                 a landing area prepared for a recovery that is not coming any more (D10)

const { LIMITS, MINUTE_MS } = require('./limits.js');
const { endOf, lands, isAhead, isOver } = require('./windows.js');
const { windowsOf, runningWindow, landingAreaOf, launchingCatapults, holdsShip, isRecoveryNear } = require('./reads.js');

const world = (subjectId, fact, kind, args = {}) => ({ source: 'world', subjectId, fact, kind, args });

function windowInputs(w, { ship, motion, now, isHeld, running }) {
  const to = (kind) => [world(ship, 'airPlan', kind, { window: w.id })];
  if (isOver(w)) return [];
  if (motion === 'LOST') return to('drop');
  if (isAhead(w)) {
    if (now - w.startAt >= LIMITS.lateMaxMin * MINUTE_MS) return to('drop');
    if (w.state === 'PLANNED' && lands(w) && w.startAt - now <= LIMITS.lockMin * MINUTE_MS) return to('lock');
    return now >= w.startAt && motion === 'STEADY' && !running ? to('open') : [];
  }
  if (now < endOf(w)) return w.state === 'CLOSING' && !isHeld ? to('done') : [];
  if (!isHeld) return to('done');
  return w.state === 'OPEN' ? to('finish') : [];
}

function deckInputs(w, ship, motion, lookups, now) {
  const mustClose = motion === 'TURNING' || motion === 'LOST';
  const isUsed = !['CLOSED', null].includes(landingAreaOf(w, ship));
  return [
    ...(isUsed && (mustClose || !isRecoveryNear(w, ship, now)) ? [world(ship, 'landingArea', 'close')] : []),
    ...(mustClose ? launchingCatapults(w, ship, lookups).map(id => world(id, 'catapult', 'shut')) : []),
  ];
}

/** @returns {object[]} Inputs, source `world`; only the first is certain to fit once another was applied */
function shipInputs(w, lookups, now) {
  return lookups.shipIds().flatMap((ship) => {
    const motion = lookups.shipMotion(ship)?.state ?? null;
    const q = { ship, motion, now, isHeld: holdsShip(w, ship).length > 0, running: runningWindow(w, ship) !== null };
    return [...windowsOf(w, ship).flatMap(x => windowInputs(x, q)), ...deckInputs(w, ship, motion, lookups, now)];
  });
}

module.exports = { shipInputs };
