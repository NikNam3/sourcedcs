// The SOT is the hub (design §5, Wiring): the weather service's only address is the SOT's, from its environment.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import { readConfig } from '../src/config.ts';

const src = new URL('../src/', import.meta.url);

test('no file names an address, another service, or a way to call one', () => {
  for (const file of readdirSync(src)) {
    const code = readFileSync(new URL(file, src), 'utf8').replace(/^\s*(\/\/|\*|\/\*).*$/gm, '');
    assert.doesNotMatch(
      code,
      /https?:|\bfetch\(|node:(http|https|net|dgram)|crc-sync|sourcedcs-web|main-website|perf\b/,
      file,
    );
    if (file !== 'config.ts') assert.doesNotMatch(code, /_URL\b/, file);
  }
});

test('the settings are the SOT, its key and the restart hour', () => {
  const env = { SOURCEDCS_SOT_URL: 'x', SOT_KEY_WEATHER: 'k' };
  assert.deepEqual(readConfig(env), { sotUrl: 'x', sotKey: 'k', restartHourZ: 6 });
  assert.throws(() => readConfig({ ...env, SOT_KEY_WEATHER: '' }), /SOT_KEY_WEATHER/);
  assert.throws(() => readConfig({ ...env, RESTART_HOUR_Z: '24' }), /RESTART_HOUR_Z/);
});
