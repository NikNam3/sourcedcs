'use strict';

/* An SRS server that only says what every pilot squawks (crc-sync src/srs-client.js: JSON lines over TCP). */

const net = require('net');

const SYNC = 2;

function startFakeSrs(port) {
  const sockets = new Set();
  let clients = [];
  const say = (s) => s.write(`${JSON.stringify({ MsgType: SYNC, Clients: clients })}\n`);
  const server = net.createServer((s) => {
    sockets.add(s);
    s.on('close', () => sockets.delete(s));
    s.on('error', () => {});
    s.resume();
    say(s);
  });
  server.listen(port, '127.0.0.1');
  return {
    /** @param {{ [name: string]: string }} codes the Mode 3/A code per pilot */
    squawk(codes) {
      clients = Object.entries(codes).map(([name, code]) => ({ ClientGuid: `tryout-${name}`, Name: name, Seat: 0, Coalition: 2,
        RadioInfo: { iff: { mode3: Number(code), status: 1, mode4: true } } }));
      for (const s of sockets) say(s);
    },
    stop() { for (const s of sockets) s.destroy(); server.close(); },
  };
}

module.exports = { startFakeSrs };
