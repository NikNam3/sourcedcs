'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, tokens, until } = require('./helpers/boot');

const DAY = 86400000;
const ago = (days) => new Date(Date.now() - days * DAY);
const dayKey = (days) => new Date(ago(days) - 5 * 3600000).toISOString().slice(0, 10);

/* Active for 30 days until 10 days ago. */
const DAYS = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [dayKey(10 + i), 120]));
const away = { id: 'v1', from: ago(9).toISOString(), until: new Date(Date.now() + DAY).toISOString() };
const start = () => boot({
  routers: ['members'],
  files: {
    'members.json': { 1: { id: '1', callsign: 'A' }, 2: { id: '2', callsign: 'B', vacations: [away] }, 3: { id: '3', callsign: 'C' } },
    'voice-activity.json': { members: { 1: { days: DAYS }, 2: { days: DAYS } }, overview: { byDateHour: {} } },
  },
});
const scoreOf = async (h, id) => (await h.call('GET', '/activity-score/' + id, tokens.admin)).body;

test('every member gets a score, and days on vacation do not count against it', async () => {
  const h = await start();
  try {
    assert.deepEqual(await scoreOf(h, '1'), { current: null, delta7d: null, updatedAt: null });
    await h.req('activity-daily-job').rebuildAll();
    const [present, onVacation, never] = [await scoreOf(h, '1'), await scoreOf(h, '2'), await scoreOf(h, '3')];
    assert.equal(never.current.score, 0.5); /* no history: the neutral start */
    assert.ok(onVacation.current.score > present.current.score);
    assert.equal(never.current.provisional, true);
  } finally { h.stop(); }
});

test('a vacation given in the admin page changes the score at once', async () => {
  const h = await start();
  try {
    await h.req('activity-daily-job').rebuildAll();
    const before = await scoreOf(h, '1');
    await h.call('POST', '/members/1/vacation', tokens.admin, { from: away.from, until: away.until });
    assert.ok((await scoreOf(h, '1')).current.score > before.current.score);
  } finally { h.stop(); }
});

test('a rebuild that failed is tried again at the next check', async () => {
  const h = await start();
  try {
    const job = h.req('activity-daily-job');
    const members = h.req('records/members');
    const { list } = members;
    let asked = 0;
    members.list = async () => { asked += 1; return { state: 'NONE', reason: 'UNREACHABLE' }; };
    job.init({ checkIntervalMs: 5 });
    await until(() => asked >= 2, 'a second try');
    assert.equal(job.getMemberScore('1'), null);
    members.list = list;
    await until(() => job.getMemberScore('1'), 'the score');
  } finally { h.stop(); }
});
