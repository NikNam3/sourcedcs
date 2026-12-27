/* STATUS BOARD (panels/ship/board/): which values a press writes. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { load, look } from './helpers/ship-kit.mjs';
import { boardSlots } from '../app/public/js/panels/ship/board/board-view.js';

const cells = (may) => [...boardSlots(look(), may).lines.text.matchAll(/data-a="(\w+)" data-v="[^"]+" tabindex/g)].map(m => m[1]);

test('event, fuel and UP for those who may say them, side number and callsign on every line that is still open', () => {
  load();
  const all = new Set(cells(() => ({ hat: 'H' })));
  assert.deepEqual([...all].sort(), ['callsign', 'event', 'fuel', 'side', 'up']);
  assert.deepEqual([...new Set(cells(() => ({ hat: null })))].sort(), ['callsign', 'side']);
});

test('UP: dotted for one on the list whose pilot has not said it, a tick once he has, nothing for the others', () => {
  const upOf = (state, may = () => ({ hat: 'H' })) => {
    load((f) => { f.snapshot.shipAircraft = f.snapshot.shipAircraft.filter(a => a.side === '407'); f.picture.cameBack = []; f.snapshot.shipAircraft[0].facts.launch.state = state; });
    const { text } = boardSlots(look(), may).lines;
    return [/data-a="up"/.test(text), />UP</.test(text), text.includes('\u2713')];
  };
  assert.deepEqual(upOf('LISTED'), [true, true, false]);
  assert.deepEqual(upOf('LISTED', () => ({ hat: null })), [false, false, false]);
  assert.deepEqual(upOf('UP_AND_READY'), [false, false, true]);
  assert.deepEqual(upOf('NONE'), [false, false, false]);
});
