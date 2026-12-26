'use strict';

// Sends Opus frames in real time, one every FRAME_MS (docs/adr/0196): the simulated pilots' calls (voices/radio.js) and the
// ATIS (atis/transmitter.js).

const FRAME_MS = 40;
/** So far ahead of its time a frame goes out: the call is whole before it begins, and a hold-up here or on the way is not heard. A receiver
 * plays by the packet numbers (crc-desktop radio/playout-schedule.js, which takes frames up to 280 ms early). */
const LEAD_MS = 120;
/** The least time between two frames, while the lead is won or won back: never several at once. */
const HURRY_MS = 30;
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
  let sentAt = -Infinity;
  let timer = null;
  /** When there is something to do next: a frame to send, or the end, the last one having been heard for its 40 ms. */
  const dueAt = () => (next < frames.length ? Math.max(sentAt + HURRY_MS, start + next * FRAME_MS - LEAD_MS) : start + next * FRAME_MS);
  function step() {
    const now = wallClock.now();
    if (now >= dueAt()) {
      if (next === frames.length) { onDone(true); return; }
      const lateMs = now - (start + next * FRAME_MS);
      if (lateMs > MAX_LATE_MS) start += lateMs;
      sentAt = now;
      if (!send(frames[next++])) { onDone(false); return; }
    }
    timer = timers.setTimeout(step, dueAt() - now);
  }
  step();
  return { stop: () => timers.clearTimeout(timer) };
}

module.exports = { playFrames, FRAME_MS, LEAD_MS, HURRY_MS };
