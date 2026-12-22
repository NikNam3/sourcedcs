'use strict';
// As many SRS connections as the channels need (docs/adr/0160 §4, 0195). SRS gives one client MAX_RADIOS (11) radios, so
// each connection is tuned to its share. The channels are opaque keys here; whoever owns the pool gives them a meaning.
// Shared by crc-desktop's session (which keeps one connection also without a channel) and crc-sync's relay (no channels,
// no connection).
//
// A channel stays on the connection it is on, so adding one never retunes a busy connection, and a new channel fills
// the first connection with room. When fewer connections are enough, the last ones close: their channels are tuned on
// the others first. Past MAX_CONNECTIONS the rest of the channels are not tuned, and `untuned()` says which.

const { MAX_RADIOS } = require('./sync-message');

const MAX_CONNECTIONS = 8;
const MAX_CHANNELS = MAX_CONNECTIONS * MAX_RADIOS;

/**
 * The channels per connection. Pure.
 * @param {string[][]} prev what each connection is tuned to now
 * @param {string[]} channels every channel wanted, in the order new ones are placed
 * @param {{perConnection?:number, minConnections?:number, maxConnections?:number}} [o]
 * @returns {{split:string[][], untuned:string[]}} `split[i]` is connection i's; never more connections than
 *   needed, and an empty one only for `minConnections`
 */
function splitChannels(prev, channels, o = {}) {
  const per = o.perConnection ?? MAX_RADIOS;
  const max = o.maxConnections ?? MAX_CONNECTIONS;
  const want = new Set(channels);
  const needed = Math.min(max, Math.max(o.minConnections ?? 0, Math.ceil(want.size / per)));
  const split = Array.from({ length: needed }, (_, i) => (prev[i] || []).filter(c => want.has(c)));
  const placed = new Set(split.flat());
  const untuned = [];
  for (const c of want) {
    if (placed.has(c)) continue;
    const room = split.find(cs => cs.length < per);
    if (room) room.push(c);
    else untuned.push(c);
  }
  return { split, untuned };
}

const sameChannels = (a, b) => a.length === b.length && a.every((c, i) => c === b[i]);

/**
 * @param {object} o
 * @param {(index:number) => {setChannels:(channels:string[]) => void, stop:() => void}} o.createConnection
 *   a connection (srs-connection.js), started by its first setChannels
 * @param {number} [o.minConnections] kept open whatever the channels, default 0
 */
function createConnectionPool(o) {
  let open = []; // [{conn, channels}], the first connection first
  let untuned = [];

  return {
    /** Every channel to be tuned now, whole. */
    setChannels(channels) {
      const r = splitChannels(open.map(c => c.channels), channels, { minConnections: o.minConnections });
      untuned = r.untuned;
      const before = open;
      open = r.split.map((cs, i) => {
        const conn = before[i] ? before[i].conn : o.createConnection(i);
        if (!before[i] || !sameChannels(before[i].channels, cs)) conn.setChannels(cs);
        return { conn, channels: cs };
      });
      for (const c of before.slice(open.length)) c.conn.stop();
    },
    /** The open connections, the first one first. */
    connections: () => open.map(c => c.conn),
    untuned: () => untuned.slice(),
    stop() {
      const before = open;
      open = [];
      for (const c of before) c.conn.stop();
    },
  };
}

module.exports = { createConnectionPool, splitChannels, MAX_CONNECTIONS, MAX_CHANNELS };
