'use strict';
// An SRS server in memory: it gives `net` and `dgram` to the code under test and routes as the real one does (ciribob's
// UDPVoiceRouter.cs, ServerSync.cs and PlayerRadioInfoBase.cs, commit d01f540, read 2026-12-22; docs/adr/0195):
//  - a packet goes once to each other client tuned to any of its channels; the sender's own radios are not looked at;
//  - intercom goes by the packet's unit id; a packet never goes back to the client that sent it;
//  - a 22-byte greeting is always echoed, but the address is stored only for a client that has sent a sync message;
//  - more retransmissions than RETRANSMISSION_NODE_LIMIT (1 on the squadron server) are dropped.
// Nothing is delivered until run(): what is sent goes into one queue, in order.

const { EventEmitter } = require('node:events');
const { MsgType, Modulation } = require('../../app/srs/sync-message');
const { decodeVoicePacket } = require('../../app/srs/voice-packet');

const NODE_LIMIT = 1;
const INTERCOM = Modulation.INTERCOM;

function canHear(info, hz, modulation, unitId) {
  return info.radios.some(r => r.modulation === modulation && (modulation === INTERCOM
    ? unitId > 0 && (info.unitId === unitId || r.IntercomUnitId === unitId)
    : r.freq > 10_000 && Math.abs(r.freq - hz) < 500));
}

function createSrsRouter() {
  const queue = [];
  const clients = new Map(); // guid -> {name, info, address, socket}
  const sockets = new Set();
  let held = null; // the sync lines kept back by holdSync()
  let strangers = 0;

  const say = (socket, msg) => { if (sockets.has(socket)) socket.emit('data', Buffer.from(`${JSON.stringify(msg)}\n`)); };
  const wireClient = (guid) => { const c = clients.get(guid); return { ClientGuid: guid, Name: c.name, RadioInfo: c.info }; };
  const tellAll = (msg) => { for (const s of [...sockets]) queue.push(() => say(s, msg)); };

  function onSync(socket, msg) {
    if (!sockets.has(socket)) return;
    const guid = msg.Client.ClientGuid;
    if (!clients.has(guid)) { clients.set(guid, { address: null, socket }); socket.guid = guid; }
    if (msg.MsgType !== MsgType.SYNC && msg.MsgType !== MsgType.RADIO_UPDATE) return;
    Object.assign(clients.get(guid), { name: msg.Client.Name, info: msg.Client.RadioInfo });
    if (msg.MsgType === MsgType.SYNC) queue.push(() => say(socket, { MsgType: MsgType.SYNC, Clients: [...clients.keys()].map(wireClient) }));
    tellAll({ MsgType: MsgType.RADIO_UPDATE, Client: wireClient(guid) });
  }

  function onDatagram(from, data) {
    const sender = clients.get(data.toString('latin1', data.length - 22));
    if (sender) sender.address = from;
    if (data.length === 22) {
      if (!sender) strangers++;
      queue.push(() => { if (!from.closed) from.emit('message', data); });
      return;
    }
    if (!sender) return;
    const p = decodeVoicePacket(data);
    if (p.retransmissionCount > NODE_LIMIT) return;
    for (const c of clients.values()) {
      if (c === sender || !c.address || !c.info) continue;
      if (!p.frequencies.some((hz, i) => canHear(c.info, hz, p.modulations[i], p.unitId))) continue;
      const to = c.address;
      queue.push(() => { if (!to.closed) to.emit('message', data); });
    }
  }

  const net = { createConnection() {
    const s = new EventEmitter();
    sockets.add(s);
    s.write = (line) => {
      const deliver = () => onSync(s, JSON.parse(line));
      if (held) held.push(deliver); else queue.push(deliver);
    };
    s.destroy = () => {
      queue.push(() => {
        sockets.delete(s);
        if (s.guid && clients.delete(s.guid)) tellAll({ MsgType: MsgType.CLIENT_DISCONNECT, Client: { ClientGuid: s.guid } });
      });
      s.emit('close');
    };
    queue.push(() => s.emit('connect'));
    return s;
  } };

  const dgram = { createSocket() {
    const s = new EventEmitter();
    s.closed = false;
    s.connect = (_port, _host, cb) => cb();
    s.send = (data) => { const copy = Buffer.from(data); queue.push(() => onDatagram(s, copy)); };
    s.close = () => { s.closed = true; };
    return s;
  } };

  return {
    deps: { net, dgram, now: () => 0, timers: { setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {} } },
    /** Delivers everything under way, and what that causes. */
    run() { while (queue.length) queue.shift()(); },
    /** The sync lines arrive late: kept back until releaseSync(). */
    holdSync() { held = []; },
    releaseSync() { queue.push(...held); held = null; },
    /** Greetings from clients the server did not know yet. */
    strangers: () => strangers,
    /** The names in the client list. */
    names: () => [...clients.values()].map(c => c.name),
  };
}

module.exports = { createSrsRouter };
