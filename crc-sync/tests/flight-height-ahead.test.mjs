// The altitude a flight will have along its way (docs/superpowers/specs/2026-12-23-ankara-sectors-design.md §5).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { heightAhead } = createRequire(import.meta.url)('../src/flight/height-ahead.js');
const at = (q, ...nms) => nms.map(nm => Math.round(heightAhead({ altFt: 30000, clearedFt: 36000, verticalFpm: 0, groundSpeedKt: 480, ...q })(nm)));

test('a climb goes on at the present rate and ends at the cleared altitude', () => {
  assert.deepEqual(at({ verticalFpm: 2000 }, 0, 8, 24, 60), [30000, 32000, 36000, 36000]); // 8 NM a minute
  assert.deepEqual(at({ clearedFt: 24000, verticalFpm: -1000 }, 8, 60), [29000, 24000]);
});

test('one not begun, or against the present way, counts 1,500 ft a minute', () => {
  assert.deepEqual(at({}, 8), [31500]);
  assert.deepEqual(at({ verticalFpm: 100 }, 8), [31500], 'hardly climbing');
  assert.deepEqual(at({ verticalFpm: -2000 }, 8), [31500], 'still descending');
  assert.deepEqual(at({ verticalFpm: null }, 8), [31500]);
});

test('level without a clearance, a speed or an altitude', () => {
  assert.deepEqual(at({ clearedFt: null, verticalFpm: 2000 }, 0, 60), [30000, 30000]);
  assert.deepEqual(at({ groundSpeedKt: null }, 60), [30000]);
  assert.deepEqual(at({ groundSpeedKt: 0 }, 60), [30000]);
  assert.equal(heightAhead({ altFt: null, clearedFt: 36000, verticalFpm: 0, groundSpeedKt: 480 })(8), null);
});
