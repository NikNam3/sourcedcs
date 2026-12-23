// One SRS client, its TCP and UDP links joined (app/srs/srs-connection.js), against fake sockets.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createSrsConnection, notReadyReason } = require('../app/srs/srs-connection');
const { radioInfoDict, MsgType } = require('../app/srs/sync-message');
const { decodeVoicePacket } = require('../app/srs/voice-packet');

const G = '0123456789abcdefghijkl';

function rig() {
  const tcp = [], udp = [], timeouts = [], heard = [], messages = [];
  const cur = { name: 'CRC', states: 0 };
  const deps = {
    net: { createConnection() { const s = new EventEmitter(); s.written = []; s.write = (b) => s.written.push(JSON.parse(b)); s.destroy = () => s.emit('close'); tcp.push(s); return s; } },
    dgram: { createSocket() { const s = new EventEmitter(); s.sent = []; s.connect = (p, h, cb) => cb(); s.send = (b) => s.sent.push(Buffer.from(b)); s.close = () => { s.closed = true; }; udp.push(s); return s; } },
    timers: { setTimeout: (fn) => { timeouts.push(fn); return fn; }, clearTimeout() {}, setInterval: () => ({}), clearInterval() {} },
    now: () => 0,
  };
  const conn = createSrsConnection({
    host: 'srs', port: 5002, guid: G, getName: () => cur.name, coalition: 2, deps,
    radioInfo: (channels) => radioInfoDict({ radios: channels.map(c => ({ hz: Number(c), modulation: 0, name: c })), unit: cur.name, unitId: 1, selected: 0 }),
    onPacket: (p, c) => heard.push([p, c]), onState: () => { cur.states++; }, onMessage: (m) => messages.push(m.MsgType),
  });
  return { conn, tcp, udp, timeouts, heard, messages, cur };
}
const greetings = (s) => s.sent.filter(b => b.toString() === G).length;
const syncAnswer = Buffer.from(`${JSON.stringify({ MsgType: MsgType.SYNC, Clients: [] })}\n`);

test('it starts with its first channels and refuses a twelfth', () => {
  const { conn, tcp } = rig();
  assert.equal(tcp.length, 0, 'nothing opens before it has channels');
  conn.setChannels(['251000000']);
  assert.equal(tcp.length, 1);
  tcp[0].emit('connect');
  assert.equal(tcp[0].written[0].MsgType, MsgType.SYNC);
  assert.equal(tcp[0].written[0].Client.ClientGuid, G);
  assert.equal(tcp[0].written[0].Client.RadioInfo.radios[0].freq, 251e6);
  conn.setChannels(['251000000', '305500000']);
  assert.equal(tcp.length, 1, 'a retune is a RADIO_UPDATE, not a new link');
  assert.equal(tcp[0].written.at(-1).Client.RadioInfo.radios[1].freq, 305.5e6);
  assert.throws(() => conn.setChannels(Array.from({ length: 12 }, (_, i) => String(250e6 + i * 1e6))), /11 radios/);
});

test('after the server\'s SYNC answer it pings again, so the server knows its voice address at once', () => {
  const { conn, tcp, udp, messages } = rig();
  conn.setChannels(['251000000']);
  tcp[0].emit('connect');
  assert.equal(greetings(udp[0]), 1, 'this one may overtake the SYNC');
  tcp[0].emit('data', syncAnswer);
  assert.equal(greetings(udp[0]), 2);
  assert.equal(udp.length, 1, 'on the same socket');
  assert.deepEqual(messages, [MsgType.SYNC], 'and the owner gets the message');
  tcp[0].emit('data', Buffer.from(`${JSON.stringify({ MsgType: MsgType.RADIO_UPDATE })}\n`));
  assert.equal(greetings(udp[0]), 2, 'no other message makes it ping');
});

test('a TCP reconnect keeps the GUID and opens a new voice socket', () => {
  const { conn, tcp, udp, timeouts } = rig();
  conn.setChannels(['251000000']);
  tcp[0].emit('connect');
  tcp[0].emit('close');
  timeouts.at(-1)();
  tcp[1].emit('connect');
  assert.equal(tcp[1].written[0].Client.ClientGuid, G);
  assert.equal(udp.length, 2);
  assert.equal(udp[0].closed, true);
  assert.equal(greetings(udp[1]), 1);
});

test('refresh tells the server a new name, and nothing when nothing changed', () => {
  const { conn, tcp, cur } = rig();
  conn.setChannels(['251000000']);
  tcp[0].emit('connect');
  const before = tcp[0].written.length;
  conn.refresh();
  assert.equal(tcp[0].written.length, before);
  cur.name = 'CRC LC';
  conn.refresh();
  assert.equal(tcp[0].written.length, before + 1);
  assert.equal(tcp[0].written.at(-1).MsgType, MsgType.RADIO_UPDATE);
  assert.equal(tcp[0].written.at(-1).Client.Name, 'CRC LC');
});

test('the state says why it is not ready; it sends only when it is, and hands on what it hears', () => {
  const { conn, tcp, udp, heard } = rig();
  const packet = { audio: Buffer.from([1]), frequencies: [251e6], modulations: [0], encryptions: [0], unitId: 1, packetNumber: 1, retransmissionCount: 0, originalGuid: G, guid: G };
  assert.equal(notReadyReason(conn.state()), 'not connected to SRS');
  conn.setChannels(['251000000']);
  tcp[0].emit('connect');
  assert.equal(notReadyReason(conn.state()), 'SRS voice link not ready');
  assert.equal(conn.send(packet), false);
  udp[0].emit('message', Buffer.from(G));
  assert.equal(notReadyReason(conn.state()), null);
  assert.equal(conn.send(packet), true);
  assert.equal(decodeVoicePacket(udp[0].sent.at(-1)).guid, G);
  udp[0].emit('message', udp[0].sent.at(-1));
  assert.equal(heard[0][0].packetNumber, 1);
  assert.equal(heard[0][1], conn);
});
