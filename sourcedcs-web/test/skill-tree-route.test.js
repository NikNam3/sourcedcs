'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, tokens } = require('./helpers/boot');

const item = (id) => ({ id, min_pass_grade: 'G' });
const TREE = { version: 2, tree: [{ id: 'root', title: 'Root', requirements: [], subModules: [], gradingItems: [item('root')] }] };
const start = (tree = TREE) => boot({ routers: ['skill-tree'], files: { 'skill-tree.json': tree } });

test('the tree is public', async () => {
  const h = await start();
  try { assert.deepEqual((await h.call('GET', '/skill-tree')).body, TREE); } finally { h.stop(); }
});

test('a version 1 file is served as version 2', async () => {
  const h = await start({ categories: [{ id: 'c', name: 'Cat', modules: [{ id: 'm', title: 'Mod', min_pass_grade: 'E' }] }] });
  try {
    const { body } = await h.call('GET', '/skill-tree');
    assert.equal(body.version, 2);
    assert.deepEqual([body.tree[0].title, body.tree[0].subModules[0].gradingItems], ['Cat', [{ id: 'm', min_pass_grade: 'E' }]]);
  } finally { h.stop(); }
});

test('a skill admin replaces the tree', async () => {
  const h = await start();
  try {
    const next = { version: 2, tree: [{ ...TREE.tree[0], title: 'New' }] };
    assert.deepEqual((await h.call('PUT', '/skill-tree', tokens.lead, next)).body, next);
    assert.deepEqual((await h.call('GET', '/skill-tree')).body, next);
  } finally { h.stop(); }
});

test('an invalid tree is 400 with its reason and changes nothing, a member gets 403', async () => {
  const h = await start();
  try {
    const r = await h.call('PUT', '/skill-tree', tokens.admin, { version: 2, tree: [{ id: 'x' }] });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /^Missing title at /);
    assert.equal((await h.call('PUT', '/skill-tree', tokens.member, TREE)).status, 403);
    assert.deepEqual((await h.call('GET', '/skill-tree')).body, TREE);
  } finally { h.stop(); }
});

/* ══════════════════════════════════════════════════════════
   normalizeSkillTree
══════════════════════════════════════════════════════════ */

const { normalizeSkillTree } = require('../records/skill-tree');

test('normalizeSkillTree: passes through an already-migrated v2 tree unchanged', () => {
  const v2 = { version: 2, tree: [{ id: 'a', title: 'A' }] };
  assert.equal(normalizeSkillTree(v2), v2);
});

test('normalizeSkillTree: migrates legacy categories/modules into v2 Module shape', () => {
  const legacy = {
    categories: [{
      id: 'cat1',
      name: 'Category One',
      modules: [{ id: 'mod1', title: 'Module One', min_pass_grade: 'G', prerequisites: ['other'] }],
    }],
  };
  const migrated = normalizeSkillTree(legacy);
  assert.equal(migrated.version, 2);
  assert.equal(migrated.tree[0].id, 'cat1');
  assert.equal(migrated.tree[0].title, 'Category One');
  assert.equal(migrated.tree[0].subModules[0].id, 'mod1');
  assert.deepEqual(migrated.tree[0].subModules[0].requirements, ['other']);
  assert.deepEqual(migrated.tree[0].subModules[0].gradingItems, [{ id: 'mod1', min_pass_grade: 'G' }]);
});

test('normalizeSkillTree: invalid min_pass_grade falls back to G', () => {
  const legacy = { categories: [{ id: 'c', modules: [{ id: 'm', min_pass_grade: 'not-a-grade' }] }] };
  const migrated = normalizeSkillTree(legacy);
  assert.equal(migrated.tree[0].subModules[0].gradingItems[0].min_pass_grade, 'G');
});

test('normalizeSkillTree: a category\'s squadrons and description stay, an empty squadron list goes', () => {
  const { tree } = normalizeSkillTree({ categories: [
    { id: 'c1', name: 'C1', description: 'd', squadrons: ['101'], modules: [] },
    { id: 'c2', name: 'C2', squadrons: [], modules: [] },
  ] });
  assert.deepEqual([tree[0].squadrons, tree[0].description], [['101'], 'd']);
  assert.equal(tree[1].squadrons, undefined);
});
