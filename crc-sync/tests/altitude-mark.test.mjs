import { test } from 'node:test';
import assert from 'node:assert/strict';

/* ERAM's field B character (STATE-MODEL-PLAN-S4-ALERTS Task 8; research §5.3): between the assigned altitude and the
 * reported Mode C, one character says how they relate. C within the tolerance; ↑/↓ moving toward it; + above it, - below
 * it (not moving toward); XXXX without Mode C; VFR/ for a VFR flight. A block altitude is met anywhere inside it. */

const { altitudeMark, MARK_TOLERANCE_FT, MARK_TREND_FPM } = await import('../src/flight-runtime/wire/altitude-mark.js');

const flight = (vertical, rules = 'IFR') => ({ facts: { vertical: { state: vertical.state ?? 'ASSIGNED', values: { alt: null, lo: null, hi: null, ...vertical } }, rules: { state: rules } } });
const track = (modeCFt, verticalFpm = 0) => ({ modeCFt, verticalFpm });

test('the tolerance and the trend are the scope\'s', () => {
  assert.equal(MARK_TOLERANCE_FT, 200);
  assert.ok(MARK_TREND_FPM > 0);
});

test('cleared for the approach: below the assigned altitude is where it is to be', () => {
  const at = { facts: { ...flight({ alt: 60 }).facts, lateral: { state: 'APPROACH_CLEARED' } } };
  assert.equal(altitudeMark(at, track(2500, -800)), '');
  assert.equal(altitudeMark(at, track(6100)), 'C');
  assert.equal(altitudeMark(at, track(9000, -1500)), '↓', 'not down to it yet');
});

test('every character', () => {
  const at = flight({ alt: 240 });
  assert.equal(altitudeMark(at, track(24100)), 'C');
  assert.equal(altitudeMark(at, track(18000, 2000)), '↑');
  assert.equal(altitudeMark(at, track(30000, -2000)), '↓');
  assert.equal(altitudeMark(at, track(25000, 0)), '+', 'above, level');
  assert.equal(altitudeMark(at, track(25000, 1500)), '+', 'climbed through');
  assert.equal(altitudeMark(at, track(23000, -1500)), '-', 'descended below');
  assert.equal(altitudeMark(at, track(null)), 'XXXX');
  assert.equal(altitudeMark(flight({ alt: null }, 'VFR'), track(8500)), 'VFR/');
  assert.equal(altitudeMark(flight({ alt: 85 }, 'VFR'), track(8500)), 'C', 'one it was assigned counts');
});

test('a block is met anywhere inside it; outside it is measured from its nearer limit', () => {
  const block = flight({ state: 'BLOCK', lo: 200, hi: 240 });
  assert.equal(altitudeMark(block, track(22000)), 'C');
  assert.equal(altitudeMark(block, track(18000, 1000)), '↑');
  assert.equal(altitudeMark(block, track(26000)), '+');
});

test('no assigned altitude and no track: no character', () => {
  assert.equal(altitudeMark(flight({}), track(24000)), null);
  assert.equal(altitudeMark(flight({ alt: 240 }), null), null);
});
