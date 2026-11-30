/* The ops-filed Bay tells "no answer" from an empty queue, and marks an old answer with its time
   (docs/wip/DES-SSOT-P04.md §5.3). Grey text only: no extra warning (dark cockpit). */

import test from 'node:test';
import assert from 'node:assert/strict';
import './helpers/client-env.mjs';

import { _renderOpsFiledCards, _refreshOpsFiledIfStale } from '../app/public/js/panels/efsp/bay/ops-cards.js';

let now = Date.now();
Date.now = () => now;

async function fetchAndRender(body, status = 200) {
  now += 60_000; // past the refresh throttle
  globalThis.fetch = async () => ({ ok: status >= 200 && status < 300, status, json: async () => body });
  await _refreshOpsFiledIfStale(document.createElement('div'));
  const el = document.createElement('div');
  _renderOpsFiledCards(el);
  return el.children;
}

test('no answer at crc-sync shows FLIGHT PLANS UNAVAILABLE, not an empty queue', async () => {
  const shown = await fetchAndRender({ ok: false, reason: 'flight plans unavailable' }, 503);
  assert.equal(shown.length, 1);
  assert.equal(shown[0].className, 'efsp-empty');
  assert.equal(shown[0].textContent, 'FLIGHT PLANS UNAVAILABLE');
});

test('a current empty answer shows the empty queue, with no as-of line', async () => {
  const shown = await fetchAndRender({ ok: true, plans: [] });
  assert.deepEqual(shown.map((c) => c.textContent), ['No filed flight plans waiting.']);
});

test('an old answer shows a grey as-of line above the cards', async () => {
  const plans = [{ id: 'P1', callsign: 'VIPER1', seed: { route: 'DCT' } }];
  const shown = await fetchAndRender({ ok: true, plans, old: true, asOf: '2026-11-30T09:05:00.000Z' });
  assert.equal(shown[0].className, 'efsp-filed-plan-asof');
  assert.equal(shown[0].textContent, 'as of 09:05Z');
  assert.equal(shown[1].className, 'efsp-filed-plan-card');
});

test('an old empty answer still shows its as-of line', async () => {
  const shown = await fetchAndRender({ ok: true, plans: [], old: true, asOf: '2026-11-30T23:59:00.000Z' });
  assert.deepEqual(shown.map((c) => c.textContent), ['as of 23:59Z', 'No filed flight plans waiting.']);
});
