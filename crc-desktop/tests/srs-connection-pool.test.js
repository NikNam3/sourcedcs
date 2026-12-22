// The channels spread over SRS connections of eleven radios (app/srs/connection-pool.js).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createConnectionPool, splitChannels, MAX_CONNECTIONS, MAX_CHANNELS } = require('../app/srs/connection-pool');

const ch = (n, from = 0) => Array.from({ length: n }, (_, i) => `c${from + i}`);

function rig(o) {
  const log = [];
  const pool = createConnectionPool({ ...o, createConnection: (index) => {
    log.push(['open', index]);
    return { index, setChannels: (cs) => log.push(['tune', index, cs.length]), stop: () => log.push(['stop', index]) };
  } });
  return { pool, log, since: () => log.splice(0) };
}

test('11 channels one connection, 12 two, 25 three; 90: 88 tuned, 2 untuned', () => {
  const sizes = (n) => splitChannels([], ch(n)).split.map(s => s.length);
  assert.deepEqual(sizes(11), [11]);
  assert.deepEqual(sizes(12), [11, 1]);
  assert.deepEqual(sizes(25), [11, 11, 3]);
  const many = splitChannels([], ch(90));
  assert.equal(MAX_CHANNELS, 88);
  assert.equal(many.split.length, MAX_CONNECTIONS);
  assert.equal(many.split.flat().length, MAX_CHANNELS);
  assert.deepEqual(many.untuned, ['c88', 'c89']);
});

test('a 12th channel leaves the first connection untouched: no message sent on it', () => {
  const { pool, since } = rig();
  pool.setChannels(ch(11));
  assert.deepEqual(since(), [['open', 0], ['tune', 0, 11]]);
  pool.setChannels(['new', ...ch(11)]);
  assert.deepEqual(since(), [['open', 1], ['tune', 1, 1]]);
});

test('a channel that goes makes room on its connection, and the next new one takes it', () => {
  const a = splitChannels([], ch(14)).split;
  const b = splitChannels(a, [...ch(14).filter(c => c !== 'c3'), 'new']);
  assert.deepEqual(b.split[0], [...ch(11).filter(c => c !== 'c3'), 'new']);
  assert.deepEqual(b.split[1], a[1]);
});

test('from 12 to 11: the channel is tuned on the first connection before the second one stops', () => {
  const { pool, since } = rig();
  pool.setChannels(ch(12));
  since();
  pool.setChannels(ch(12).slice(1));
  assert.deepEqual(since(), [['tune', 0, 11], ['stop', 1]]);
  assert.deepEqual(pool.connections().map(c => c.index), [0]);
});

test('no channels: no connection', () => {
  const { pool, since } = rig();
  pool.setChannels([]);
  assert.deepEqual(since(), []);
  pool.setChannels(ch(12));
  since();
  pool.setChannels([]);
  assert.deepEqual(since(), [['stop', 0], ['stop', 1]]);
  assert.deepEqual(pool.connections(), []);
  pool.setChannels(ch(1));
  pool.stop();
  assert.deepEqual(since(), [['open', 0], ['tune', 0, 1], ['stop', 0]]);
});

test('minConnections 1: the first connection is there without a channel, and stays when the last one goes', () => {
  const { pool, since } = rig({ minConnections: 1 });
  pool.setChannels([]);
  assert.deepEqual(since(), [['open', 0], ['tune', 0, 0]]);
  pool.setChannels(ch(2));
  pool.setChannels([]);
  assert.deepEqual(since(), [['tune', 0, 2], ['tune', 0, 0]]);
});
