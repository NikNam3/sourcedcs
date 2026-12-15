'use strict';
/* Voice activity: what the Wing Admin page reads, and how calls become minutes. */
const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const { boot, tokens } = require('./helpers/boot');

const DAY = 86400000;
const dayKey = (daysAgo) => new Date(Date.now() - 5 * 3600000 - daysAgo * DAY).toISOString().slice(0, 10);
const hours = (entries) => Object.assign(new Array(24).fill(0), entries);
const MEMBERS = { 1: { id: '1', callsign: 'GHOST', active: true }, 2: { id: '2', callsign: 'ANVIL', active: true } };

const stored = () => ({
  members: { 1: { inCallSince: null, lastCallEnd: '2026-01-01T10:00:00.000Z', days: { [dayKey(0)]: 30, [dayKey(1)]: 60, [dayKey(400)]: 5 } } },
  overview: { byDateHour: { [dayKey(0)]: hours({ 18: 30 }), [dayKey(1)]: hours({ 18: 20, 19: 40 }), [dayKey(60)]: hours({ 3: 7 }) } },
});

const start = (files = { 'voice-activity.json': stored() }) =>
  boot({ routers: ['members'], files: { 'members.json': MEMBERS, ...files } });
const read = async (h, path) => (await h.call('GET', path, tokens.admin)).body;

test('a member\'s days; none for one without calls, 404 for an unknown one', async () => {
  const h = await start();
  try {
    const { days } = await read(h, '/voice-activity/member/1');
    assert.deepEqual([days[dayKey(0)], days[dayKey(1)]], [30, 60]);
    assert.deepEqual(await read(h, '/voice-activity/member/2'), { days: {} });
    assert.equal((await h.call('GET', '/voice-activity/member/9', tokens.admin)).status, 404);
    assert.equal((await h.call('GET', '/voice-activity/member/1', tokens.member)).status, 403);
  } finally { h.stop(); }
});

test('the member list shows the end of the last call', async () => {
  const h = await start();
  try {
    const list = await read(h, '/members');
    assert.deepEqual(list.map(m => [m.callsign, m.inCall, m.lastCallEnd]), [['ANVIL', false, null], ['GHOST', false, '2026-01-01T10:00:00.000Z']]);
  } finally { h.stop(); }
});

test('the overview by day, week and hour', async () => {
  const h = await start();
  try {
    const daily = await read(h, '/voice-activity/overview?mode=daily&range=30');
    assert.equal(daily.days.length, 30);
    assert.deepEqual(daily.days.slice(-3).map(d => [d.date, d.minutes]), [[dayKey(2), 0], [dayKey(1), 60], [dayKey(0), 30]]);

    const weekly = await read(h, '/voice-activity/overview?mode=weekly&range=90');
    assert.equal(weekly.weeks.reduce((sum, w) => sum + w.minutes, 0), 97);
    assert.ok(weekly.weeks.every(w => new Date(w.weekStart).getUTCDay() === 1));

    assert.deepEqual(await read(h, '/voice-activity/overview?mode=hourly&range=30'), { mode: 'hourly', buckets: hours({ 18: 50, 19: 40 }) });
    assert.equal((await read(h, '/voice-activity/overview?mode=hourly&range=90')).buckets[3], 7);
    assert.equal((await read(h, '/voice-activity/overview')).days.length, 90);
  } finally { h.stop(); }
});

/* ── From calls to minutes ── */

/* Runs `steps` with the clock in the test's hands: `at('05:30')` on 2026-01-02. */
async function onTheClock(steps) {
  const h = await start({});
  const calls = h.req('voice-calls');
  const activity = h.req('records/voice-activity');
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-01-02T00:00:00Z') });
  const at = (time) => mock.timers.setTime(Date.parse('2026-01-02T' + time + ':00Z'));
  const days = async (id = '1') => (await activity.memberDays(id)).value;
  try { await steps({ h, calls, activity, at, days }); } finally { mock.timers.reset(); h.stop(); }
}
const inChannel = (channel, user = '1') => ({ user_id: user, channel_id: channel });

test('a call over 05:00 UTC counts for both squadron days', () => onTheClock(async ({ calls, activity, at, days }) => {
  at('04:30');
  await calls.update(inChannel('a'));
  assert.equal(calls.isInCall('1'), true);
  at('05:30');
  await calls.update(inChannel(null));
  assert.equal(calls.isInCall('1'), false);
  assert.deepEqual(await days(), { '2026-01-01': 30, '2026-01-02': 30 });
  assert.deepEqual((await activity.lastCallEnds()).value, { 1: '2026-01-02T05:30:00.000Z' });
  assert.deepEqual((await activity.overview('hourly', 30)).value.buckets.slice(3, 7), [0, 30, 30, 0]);
}));

test('muting changes nothing, and a move to another channel does not end the call', () => onTheClock(async ({ calls, activity, at, days }) => {
  at('10:00');
  await calls.update(inChannel('a'));
  at('10:10');
  await calls.update({ ...inChannel('a'), self_mute: true });
  at('10:20');
  await calls.update(inChannel('b'));
  assert.deepEqual([await days(), (await activity.lastCallEnds()).value], [{}, {}]);
  at('10:40');
  await calls.update(inChannel(null));
  assert.deepEqual(await days(), { '2026-01-02': 40 });
}));

test('a fresh snapshot starts the clock of who is there and ends the call of who is not', () => onTheClock(async ({ calls, activity, at, days }) => {
  at('10:00');
  await calls.reconcile([inChannel('a', '1'), inChannel(null, '3')]);
  at('10:30');
  await calls.reconcile([inChannel('a', '2')]);
  assert.deepEqual([calls.isInCall('1'), calls.isInCall('2'), calls.isInCall('3')], [false, true, false]);
  assert.deepEqual([await days('1'), await days('2')], [{ '2026-01-02': 30 }, {}]);
  assert.deepEqual(Object.keys((await activity.lastCallEnds()).value), ['1']);
}));

test('a checkpoint credits a running call, and two at once credit it once', () => onTheClock(async ({ calls, activity, at, days }) => {
  at('10:00');
  await calls.update(inChannel('a'));
  at('10:05');
  await Promise.all([calls.checkpoint(), calls.checkpoint()]);
  assert.deepEqual(await days(), { '2026-01-02': 5 });
  assert.equal(calls.isInCall('1'), true);
  assert.deepEqual((await activity.lastCallEnds()).value, {});
}));

test('minutes that could not be saved still count, and the next checkpoint writes them', () => onTheClock(async ({ h, calls, at, days }) => {
  const jsonFile = h.req('json-file');
  const { saveJSON } = jsonFile;
  at('10:00');
  await calls.update(inChannel('a'));
  at('10:15');
  jsonFile.saveJSON = () => { throw new Error('disk full'); };
  await calls.update(inChannel(null));
  assert.deepEqual(await days(), { '2026-01-02': 15 });
  const written = [];
  jsonFile.saveJSON = (file, value) => { written.push(value); saveJSON(file, value); };
  await calls.checkpoint();
  await calls.checkpoint();
  assert.deepEqual(written.map(v => v.members[1].days), [{ '2026-01-02': 15 }]);
}));

test('days older than 370 days are dropped', async () => {
  const h = await start();
  try {
    const activity = h.req('records/voice-activity');
    await activity.prune();
    assert.deepEqual(Object.keys((await activity.memberDays('1')).value).sort(), [dayKey(1), dayKey(0)]);
  } finally { h.stop(); }
});
