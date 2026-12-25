// The soak's time. Fast motion: Date, setInterval, setTimeout and performance.now follow a clock the soak moves, so crc-sync's
// own timers run as they do on the server, hours in minutes. Real time: nothing is replaced and `pass` waits.
import { mock } from 'node:test';

const flush = () => new Promise(r => setImmediate(r)); // the promises of what just ran (the fake SOT's answers)

/** @param {{ start: number, realtime: boolean }} d */
export function createClock({ start, realtime }) {
  const sleep = globalThis.setTimeout;
  if (!realtime) {
    mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: start });
    performance.now = () => Date.now() - start; // the mission clock advances on it (src/mission-clock.js)
  }
  const from = Date.now();
  return {
    minutes: () => (Date.now() - from) / 60000,
    async pass(ms) {
      if (realtime) await new Promise(r => sleep(r, ms)); else mock.timers.tick(ms);
      await flush();
    },
    stop() { if (!realtime) { mock.timers.reset(); delete performance.now; } },
  };
}

/** Milliseconds of processor time this process has used: a busy machine does not make it longer. */
export function cpuMs() {
  const { user, system } = process.cpuUsage();
  return (user + system) / 1000;
}

/** Real milliseconds, whatever the soak's clock says. */
export const realMs = () => Number(process.hrtime.bigint()) / 1e6;
