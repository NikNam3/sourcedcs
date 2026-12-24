'use strict';

// Sends Opus frames in real time, one every FRAME_MS (docs/adr/0196): the simulated pilots' calls (voices/radio.js) and the
// ATIS (atis/transmitter.js).

const FRAME_MS = 40;
/** Later than this the rest moves back; sent all at once, the late frames would play over each other. */
const MAX_LATE_MS = 80;

/**
 * Starts at once; the first frame may go out, and onDone be called, before it returns.
 * @param {object} o
 * @param {Buffer[]} o.frames
 * @param {(audio: Buffer) => boolean} o.send false when it could not be sent, which ends it there
 * @param {(isWhole: boolean) => void} o.onDone once: true when the last frame has been heard, false when a send failed; never
 *   after stop()
 * @param {{ now(): number }} o.wallClock @param {{ setTimeout, clearTimeout }} o.timers
 * @returns {{ stop(): void }}
 */
function playFrames({ frames, send, onDone, wallClock, timers }) {
  let start = wallClock.now();
  let next = 0;
  let timer = null;
  function step() {
    const lateMs = wallClock.now() - (start + next * FRAME_MS);
    if (lateMs > MAX_LATE_MS) start += lateMs;
    while (next < frames.length && start + next * FRAME_MS <= wallClock.now()) if (!send(frames[next++])) { onDone(false); return; }
    // the last frame is heard for its 40 ms before anything else may start
    if (wallClock.now() < start + frames.length * FRAME_MS) timer = timers.setTimeout(step, start + next * FRAME_MS - wallClock.now());
    else onDone(true);
  }
  step();
  return { stop: () => timers.clearTimeout(timer) };
}

module.exports = { playFrames, FRAME_MS };
