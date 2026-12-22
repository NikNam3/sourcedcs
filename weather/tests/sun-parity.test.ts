import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

import { sunTimes } from '../src/sun.ts';
import { DAY_MS } from '../src/time.ts';

const crcSync = createRequire(import.meta.url)('../../crc-sync/src/flight/sun.js') as { sunTimes: typeof sunTimes };

test("sunrise and sunset are crc-sync's to the millisecond", () => {
  for (const [lat, lon] of [
    [37.002, 35.426],
    [-33.9, 18.6],
    [51.5, -0.1],
  ] as const) {
    for (let day = 0; day < 366; day += 7) {
      const ms = Date.UTC(2026, 0, 1) + day * DAY_MS + 5_000_000;
      assert.deepEqual(sunTimes(lat, lon, ms), crcSync.sunTimes(lat, lon, ms));
    }
  }
});
