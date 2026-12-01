// The client's typing check (crc-desktop frequency-state.js) answers like the SOT's channel rule, so a typo is caught
// before a round trip and never passes there only to be refused here (DES-SSOT-P05-FREQ §4).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { channelProblem } from '../src/domains/frequencies/channel.ts';

type FrequencyState = {
  FREQUENCY_LIMITS: { min: number; max: number };
  frequencyChannelProblem(mhz: number): string | null;
};

const CLIENT = new URL('../../crc-desktop/app/public/js/panels/efsp/frequency-state.js', import.meta.url).href;
const VALUES = [
  30, 118.0, 118.005, 118.01, 118.015, 118.02, 121.5, 136.975, 137.0, 225.0, 251.0, 251.01, 399.975, 400.0, 400.1,
];

test('channel.ts and crc-desktop frequency-state.js agree', async () => {
  const client = (await import(CLIENT)) as FrequencyState;
  const { min, max } = client.FREQUENCY_LIMITS;
  for (const mhz of VALUES) {
    // The client checks the range before the channel (parseFrequencyInput); the SOT's rule is both.
    const clientOk = mhz >= min && mhz <= max && client.frequencyChannelProblem(mhz) === null;
    assert.equal(channelProblem(mhz) === null, clientOk, String(mhz));
  }
});
