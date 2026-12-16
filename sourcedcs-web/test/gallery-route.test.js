'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { boot, tokens } = require('./helpers/boot');

const ITEMS = [
  { src: '/gallery-uploads/a.png', alt: 'A', caption: 'CA' },
  { src: 'gallery/shot-01.svg', alt: 'B', caption: 'CB' },
];
const start = (files = { 'gallery.json': ITEMS }) => boot({ routers: ['gallery'], files });

test('without a stored gallery the six default pictures are served', async () => {
  const h = await start({});
  try {
    const { body } = await h.call('GET', '/gallery');
    assert.equal(body.length, 6);
    assert.equal(body[0].src, 'gallery/shot-01.svg');
  } finally { h.stop(); }
});

test('replace keeps src, alt and caption only', async () => {
  const h = await start();
  try {
    const r = await h.call('PUT', '/gallery', tokens.admin, [{ src: ' x.png ', alt: 'a', other: 1 }]);
    assert.deepEqual(r.body, [{ src: 'x.png', alt: 'a', caption: '' }]);
    assert.deepEqual((await h.call('GET', '/gallery')).body, r.body);
  } finally { h.stop(); }
});

test('101 pictures, or no list, are 400 and a member gets 403', async () => {
  const h = await start();
  try {
    const many = await h.call('PUT', '/gallery', tokens.admin, new Array(101).fill({ src: 'x' }));
    assert.deepEqual([many.status, many.body.error], [400, 'Too many gallery items']);
    assert.equal((await h.call('PUT', '/gallery', tokens.admin, {})).body.error, 'Expected array');
    assert.equal((await h.call('PUT', '/gallery', tokens.member, [])).status, 403);
  } finally { h.stop(); }
});

test('deleting an uploaded picture deletes its file, deleting a shipped one deletes none', async () => {
  const h = await start();
  const { UPLOADS_DIR } = h.req('store');
  const uploaded = path.join(UPLOADS_DIR, 'a.png'), other = path.join(UPLOADS_DIR, 'shot-01.svg');
  fs.writeFileSync(uploaded, 'x'); fs.writeFileSync(other, 'x');
  try {
    assert.deepEqual((await h.call('DELETE', '/gallery/0', tokens.admin)).body, { ok: true });
    assert.equal(fs.existsSync(uploaded), false);
    assert.deepEqual((await h.call('GET', '/gallery')).body, [ITEMS[1]]);
    await h.call('DELETE', '/gallery/0', tokens.admin);
    assert.equal(fs.existsSync(other), true);
  } finally { h.stop(); }
});

test('an index outside the list is 400', async () => {
  const h = await start();
  try {
    for (const idx of ['9', '-1', 'x']) {
      const r = await h.call('DELETE', '/gallery/' + idx, tokens.admin);
      assert.deepEqual([r.status, r.body.error], [400, 'Invalid index']);
    }
  } finally { h.stop(); }
});

test('a delete that cannot be saved keeps the picture and its file', async () => {
  const h = await start();
  const uploaded = path.join(h.req('store').UPLOADS_DIR, 'a.png');
  fs.writeFileSync(uploaded, 'x');
  try {
    h.req('json-file').saveJSON = () => { throw new Error('disk full'); };
    const r = await h.call('DELETE', '/gallery/0', tokens.admin);
    assert.deepEqual([r.status, r.body.error], [500, 'Failed to save gallery: disk full']);
    assert.deepEqual((await h.call('GET', '/gallery')).body, ITEMS);
    assert.equal(fs.existsSync(uploaded), true);
  } finally { h.stop(); }
});
