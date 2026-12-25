// Sound on the air in real time (src/radio/play-frames.js), over a clock of the test's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { playFrames, FRAME_MS, LEAD_MS, HURRY_MS } = createRequire(import.meta.url)('../src/radio/play-frames.js');

/** Plays `count` frames; `heldUpAt` ms in, nothing runs for `heldUpMs`. @returns the ms each went out at, and the end */
function played(count, { heldUpAt = Infinity, heldUpMs = 0 } = {}) {
  let now = 0, wake = null, endedAt = null;
  const sentAt = [];
  playFrames({ frames: Array.from({ length: count }, (_, i) => i), send: () => sentAt.push(now) > 0, onDone: () => { endedAt = now; },
    wallClock: { now: () => now }, timers: { setTimeout: (step, ms) => { wake = { step, at: now + ms }; }, clearTimeout() {} } });
  while (endedAt === null) {
    now = wake.at >= heldUpAt && wake.at < heldUpAt + heldUpMs ? heldUpAt + heldUpMs : wake.at;
    wake.step();
  }
  return { sentAt, endedAt };
}
/** How long the hearer would wait for the latest frame, one that plays them in time from the first on. */
const latest = ({ sentAt }) => Math.max(...sentAt.map((at, i) => at - i * FRAME_MS));

test('each frame goes out ahead of its time, and the call ends when it has been heard', () => {
  const p = played(20);
  assert.deepEqual(p.sentAt.slice(0, 3), [0, HURRY_MS, 2 * HURRY_MS]);
  assert.equal(p.sentAt[19], 19 * FRAME_MS - LEAD_MS);
  assert.equal(p.endedAt, 20 * FRAME_MS);
});

test('a hold-up as long as the lead is not heard', () => {
  const p = played(40, { heldUpAt: 901, heldUpMs: LEAD_MS });
  assert.ok(latest(p) <= FRAME_MS, `${latest(p)} ms late`); // a receiver waits 80
  assert.equal(p.endedAt, 40 * FRAME_MS);
});

test('after a long one the rest moves back, and is not sent all at once', () => {
  const p = played(40, { heldUpAt: 401, heldUpMs: 1000 });
  assert.ok(p.endedAt > 40 * FRAME_MS + 800);
  assert.ok(p.sentAt.every((at, i) => i === 0 || at - p.sentAt[i - 1] >= HURRY_MS));
});
