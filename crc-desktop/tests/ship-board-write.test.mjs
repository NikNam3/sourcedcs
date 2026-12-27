/* STATUS BOARD (panels/ship/board/): which values a press writes. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { load, look } from './helpers/ship-kit.mjs';
import { boardSlots } from '../app/public/js/panels/ship/board/board-view.js';

const cells = (may) => [...boardSlots(look(), may).lines.text.matchAll(/data-a="(\w+)" data-v="[^"]+" tabindex/g)].map(m => m[1]);

test('event and fuel for those who may say them, side number and callsign on every line that is still open', () => {
  load();
  const all = new Set(cells(() => ({ hat: 'H' })));
  assert.deepEqual([...all].sort(), ['callsign', 'event', 'fuel', 'side']);
  assert.deepEqual([...new Set(cells(() => ({ hat: null })))].sort(), ['callsign', 'side']);
});
