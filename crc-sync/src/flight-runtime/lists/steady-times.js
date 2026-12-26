'use strict';

// Times that stand still: an estimate moves by seconds with every radar return, and the minute shown would jump to and fro and its row be sent
// each time. The minute said stays until the estimate is MOVED_MS away from it.

const MINUTE_MS = 60_000;
const MOVED_MS = 45_000;
const FORGET_MS = 60_000;

/** @param {{ now() }} clock @returns {(key: string, ms: number) => number} the time to say for `key`, a whole minute */
function createSteadyTimes(clock) {
  const said = new Map(); // key -> { at, asked }
  let swept = clock.now();

  function sweep(now) {
    if (Math.abs(now - swept) < FORGET_MS) return; // the mission clock may go back
    swept = now;
    for (const [key, { asked }] of said) if (Math.abs(now - asked) >= FORGET_MS) said.delete(key);
  }

  return (key, ms) => {
    const now = clock.now();
    sweep(now);
    const before = said.get(key)?.at;
    const at = before !== undefined && Math.abs(ms - before) < MOVED_MS ? before : Math.round(ms / MINUTE_MS) * MINUTE_MS;
    said.set(key, { at, asked: now });
    return at;
  };
}

module.exports = { createSteadyTimes };
