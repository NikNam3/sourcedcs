'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, tokens } = require('./helpers/boot');

const SQUADRONS = [
  { id: '101', designator: '101st', name: 'Vipers', airframe: 'F-16C', tags: ['SEAD'], shortDesc: 's', fullDesc: 'f', image: '' },
  { id: '102', designator: '102nd', name: 'Hornets', airframe: 'F/A-18C', tags: [], shortDesc: '', fullDesc: '', image: '' },
];
const start = () => boot({ routers: ['squadrons'], files: { 'squadrons.json': SQUADRONS } });

test('the list and a single squadron are public, an unknown one is 404', async () => {
  const h = await start();
  try {
    assert.deepEqual((await h.call('GET', '/squadrons')).body, SQUADRONS);
    assert.deepEqual((await h.call('GET', '/squadrons/102')).body, SQUADRONS[1]);
    const r = await h.call('GET', '/squadrons/999');
    assert.deepEqual([r.status, r.body.error], [404, 'Squadron not found']);
  } finally { h.stop(); }
});

test('create: 201 with clean fields, 409 for a used id, 400 without a name, 403 for a member', async () => {
  const h = await start();
  try {
    const body = { id: ' 103 ', designator: '103rd', name: 'Eagles', tags: ['CAP', 7] };
    const r = await h.call('POST', '/squadrons', tokens.admin, body);
    assert.equal(r.status, 201);
    assert.deepEqual(r.body, { id: '103', designator: '103rd', name: 'Eagles', airframe: '', tags: ['CAP', '7'], shortDesc: '', fullDesc: '', image: '' });
    const used = await h.call('POST', '/squadrons', tokens.admin, { ...body, id: '101' });
    assert.deepEqual([used.status, used.body.error], [409, 'Squadron ID already exists']);
    assert.equal((await h.call('POST', '/squadrons', tokens.admin, { id: '1', designator: 'x' })).status, 400);
    assert.equal((await h.call('POST', '/squadrons', tokens.member, body)).status, 403);
  } finally { h.stop(); }
});

test('update changes only the known fields', async () => {
  const h = await start();
  try {
    const r = await h.call('PUT', '/squadrons/101', tokens.admin, { id: 'x', name: 'Cobras', other: 1 });
    assert.deepEqual(r.body, { ...SQUADRONS[0], name: 'Cobras' });
    assert.deepEqual((await h.call('GET', '/squadrons/101')).body, r.body);
    assert.equal((await h.call('PUT', '/squadrons/999', tokens.admin, {})).status, 404);
  } finally { h.stop(); }
});

test('delete, then it is 404', async () => {
  const h = await start();
  try {
    assert.deepEqual((await h.call('DELETE', '/squadrons/101', tokens.admin)).body, { ok: true });
    assert.equal((await h.call('DELETE', '/squadrons/101', tokens.admin)).status, 404);
    assert.deepEqual((await h.call('GET', '/squadrons')).body, [SQUADRONS[1]]);
  } finally { h.stop(); }
});

test('a save that fails is a 500 with its reason, and the old value stays', async () => {
  const h = await start();
  try {
    h.req('json-file').saveJSON = () => { throw new Error('disk full'); };
    const r = await h.call('PUT', '/squadrons/101', tokens.admin, { name: 'Cobras' });
    assert.deepEqual([r.status, r.body], [500, { error: 'disk full' }]);
    assert.equal((await h.call('GET', '/squadrons/101')).body.name, 'Vipers');
  } finally { h.stop(); }
});

test('a used id is refused however it is written', async () => {
  const h = await start();
  try {
    for (const id of ['  101 ', 101]) {
      assert.equal((await h.call('POST', '/squadrons', tokens.admin, { id, designator: 'x', name: 'x' })).status, 409);
    }
  } finally { h.stop(); }
});
