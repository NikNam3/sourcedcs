// The client's mission clock (app/public/js/mission-clock.js): it advances crc-sync's last `game-time` in real time,
// except while crc-sync says the mission is paused (MISSION_HELD, docs/adr/0129): a paused game clock does not move.
// A WALL clock keeps crc-sync's reason, which the topbar shows in words.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const clock = await import('../app/public/js/mission-clock.js');

test('MISSION advances in real time; MISSION_HELD stays where crc-sync held it; the unpause runs again', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 9, 17, 10, 0, 0) });
  const z = Date.UTC(2016, 5, 21, 1, 40, 0);
  clock.updateGameTime({ zuluMs: z, source: 'MISSION', reason: null });
  t.mock.timers.tick(3000);
  assert.equal(clock.missionNow(), z + 3000);
  clock.updateGameTime({ zuluMs: z + 12000, source: 'MISSION_HELD', reason: null });
  t.mock.timers.tick(9 * 60000);
  assert.equal(clock.missionNow(), z + 12000);
  assert.equal(clock.missionClockSource(), 'MISSION_HELD');
  clock.updateGameTime({ zuluMs: z + 1000, source: 'MISSION', reason: null });
  t.mock.timers.tick(2000);
  assert.equal(clock.missionNow(), z + 3000);
});

test('WALL keeps its reason; a mission clock has none', () => {
  clock.updateGameTime({ zuluMs: Date.now(), source: 'WALL', reason: 'NO_DCS' });
  assert.equal(clock.missionClockSource(), 'WALL');
  assert.equal(clock.missionClockReason(), 'NO_DCS');
  clock.updateGameTime({ zuluMs: Date.now(), source: 'MISSION', reason: null });
  assert.equal(clock.missionClockReason(), null);
  clock.updateGameTime({ zuluMs: Date.now(), source: 'WALL' });
  assert.equal(clock.missionClockReason(), null, 'a frame without reason');
});

test('each WALL reason reads as short plain words; an unknown one as its code', () => {
  assert.equal(clock.clockReasonText('NO_DCS'), 'DCS not connected');
  assert.equal(clock.clockReasonText('NO_SAMPLE'), 'no mission time from DCS yet');
  assert.equal(clock.clockReasonText('UNKNOWN_THEATER'), 'no theater data in the source of truth');
  assert.equal(clock.clockReasonText('UNREACHABLE'), 'source of truth unreachable');
  assert.equal(clock.clockReasonText('NOT_CONFIGURED'), 'source of truth not configured');
  assert.equal(clock.clockReasonText('UNAUTHORIZED'), 'source of truth refused the key');
  assert.equal(clock.clockReasonText('FORBIDDEN'), 'not allowed by the source of truth');
  assert.equal(clock.clockReasonText('UNKNOWN_ITEM'), 'source of truth has no sim time');
  assert.equal(clock.clockReasonText('BAD_RESPONSE'), 'bad answer from the source of truth');
  assert.equal(clock.clockReasonText('SOMETHING_NEW'), 'SOMETHING_NEW');
  assert.equal(clock.clockReasonText(null), null);
});

test('the WALL title is the fixed sentence plus the reason in words', () => {
  assert.equal(clock.wallClockTitle('NO_DCS'), 'Not mission time — showing real UTC (DCS not connected)');
  assert.equal(clock.wallClockTitle(null), 'Not mission time — showing real UTC');
});
