'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, tokens } = require('./helpers/boot');

const start = () => boot({ routers: ['roster'] });

test('without a stored order the default is served, to anyone', async () => {
  const h = await start();
  try {
    const r = await h.call('GET', '/role-sort-order');
    assert.deepEqual(r.body, ['Project Lead', 'Squadron Lead', 'Flight Lead', 'Element Lead', 'RIO', 'Pilot']);
  } finally { h.stop(); }
});

test('a new order is trimmed, loses its empty labels and is served', async () => {
  const h = await start();
  try {
    const r = await h.call('PUT', '/role-sort-order', tokens.admin, [' Lead ', '', '  ', 'Pilot']);
    assert.deepEqual(r.body, ['Lead', 'Pilot']);
    assert.deepEqual((await h.call('GET', '/role-sort-order')).body, ['Lead', 'Pilot']);
  } finally { h.stop(); }
});

test('33 labels, or no list, are 400 and a member gets 403', async () => {
  const h = await start();
  try {
    const many = await h.call('PUT', '/role-sort-order', tokens.admin, new Array(33).fill('x'));
    assert.deepEqual([many.status, many.body.error], [400, 'Too many role entries']);
    assert.equal((await h.call('PUT', '/role-sort-order', tokens.admin, {})).status, 400);
    assert.equal((await h.call('PUT', '/role-sort-order', tokens.member, [])).status, 403);
  } finally { h.stop(); }
});
