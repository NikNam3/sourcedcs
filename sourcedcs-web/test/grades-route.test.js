'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, tokens, until } = require('./helpers/boot');

const item = (id) => ({ id, min_pass_grade: 'G' });
/* Module `two` has the items a and b, module `one` a single one. */
const TREE = { version: 2, tree: [
  { id: 'two', title: 'Two', requirements: [], subModules: [], gradingItems: [item('two::a'), item('two::b')] },
  { id: 'one', title: 'One', requirements: [], subModules: [], gradingItems: [item('one')] },
] };
const request = (id, pilot, over) => ({ id, pilot_id: pilot, module_id: 'two', status: 'open', discord_message_id: null, ...over });
const GRADE = { grade: 'G', notes: '', graded_at: '2026-01-01T00:00:00.000Z', graded_by: 'X' };

const start = (files, env) => boot({
  routers: ['skill-tree', 'grading-requests'], files: { 'skill-tree.json': TREE, ...files }, env,
});
const requestIds = async (h) => (await h.call('GET', '/grading-requests', tokens.admin)).body.map(r => r.id);

test('an admin reads every pilot\'s grades, a member only their own', async () => {
  const grades = { 'u-member': { one: GRADE }, 'u-x': { one: GRADE } };
  const h = await start({ 'skill-grades.json': grades });
  try {
    assert.deepEqual((await h.call('GET', '/skill-grades', tokens.admin)).body, grades);
    assert.deepEqual((await h.call('GET', '/skill-grades', tokens.member)).body, { 'u-member': { one: GRADE } });
    assert.deepEqual((await h.call('GET', '/skill-grades', tokens.member2)).body, { 'u-member2': {} });
    assert.deepEqual((await h.call('GET', '/skill-grades/u-x', tokens.admin)).body, { one: GRADE });
    assert.deepEqual((await h.call('GET', '/skill-grades/nobody', tokens.admin)).body, {});
    assert.equal((await h.call('GET', '/skill-grades/u-x', tokens.member)).status, 403);
  } finally { h.stop(); }
});

test('a grade is stored with its grader, and its notes are cut at 500', async () => {
  const h = await start();
  try {
    const r = await h.call('PUT', '/skill-grades/u-x/one', tokens.admin, { grade: 'E', notes: 'n'.repeat(600) });
    assert.equal(r.status, 200);
    assert.deepEqual([r.body.grade, r.body.notes.length, r.body.graded_by], ['E', 500, 'Admin Name']);
    assert.deepEqual((await h.call('GET', '/skill-grades/u-x', tokens.admin)).body, { one: r.body });
  } finally { h.stop(); }
});

test('an unknown grade is 400, a member gets 403', async () => {
  const h = await start();
  try {
    const r = await h.call('PUT', '/skill-grades/u-x/one', tokens.admin, { grade: 'X' });
    assert.deepEqual([r.status, r.body.error], [400, 'grade must be one of U, F, G, E']);
    assert.equal((await h.call('PUT', '/skill-grades/u-x/one', tokens.member, { grade: 'G' })).status, 403);
  } finally { h.stop(); }
});

test('a deleted grade is gone, a missing one is 404', async () => {
  const h = await start({ 'skill-grades.json': { 'u-x': { one: GRADE, 'two::a': GRADE } } });
  try {
    assert.deepEqual((await h.call('DELETE', '/skill-grades/u-x/one', tokens.admin)).body, { ok: true });
    assert.deepEqual((await h.call('GET', '/skill-grades/u-x', tokens.admin)).body, { 'two::a': GRADE });
    for (const path of ['u-x/one', 'nobody/one']) {
      const r = await h.call('DELETE', '/skill-grades/' + path, tokens.admin);
      assert.deepEqual([r.status, r.body.error], [404, 'Grade not found']);
    }
  } finally { h.stop(); }
});

test('the last grade of a module closes the pilot\'s requests for it and those without a module', async () => {
  const h = await start({ 'grading-requests.json': [
    request(1, 'u-x'), request(2, 'u-x', { module_id: null }), request(3, 'u-x', { module_id: 'one' }), request(4, 'u-y'),
  ] });
  try {
    await h.call('PUT', '/skill-grades/u-x/two::a', tokens.admin, { grade: 'G' });
    assert.deepEqual(await requestIds(h), [1, 2, 3, 4]);
    await h.call('PUT', '/skill-grades/u-x/two::b', tokens.admin, { grade: 'U' });
    assert.deepEqual(await requestIds(h), [3, 4]);
  } finally { h.stop(); }
});

test('an item the tree does not know counts as its own, fully graded module', async () => {
  const h = await start({ 'grading-requests.json': [request(1, 'u-x', { module_id: 'gone' }), request(2, 'u-x')] });
  try {
    await h.call('PUT', '/skill-grades/u-x/gone', tokens.admin, { grade: 'G' });
    assert.deepEqual(await requestIds(h), [2]);
  } finally { h.stop(); }
});

test('a closed request\'s Discord message is deleted', async () => {
  const h = await start(
    { 'grading-requests.json': [request(1, 'u-x', { module_id: 'one', discord_message_id: 'm9' })] },
    { DISCORD_BOT_TOKEN: 't', GRADING_CHANNEL_ID: 'c1' },
  );
  try {
    const deleted = [];
    h.req('discord-client').discordDelete = async (path) => { deleted.push(path); };
    await h.call('PUT', '/skill-grades/u-x/one', tokens.admin, { grade: 'G' });
    await until(() => deleted.length, 'the Discord delete');
    assert.deepEqual(deleted, ['/channels/c1/messages/m9']);
  } finally { h.stop(); }
});
