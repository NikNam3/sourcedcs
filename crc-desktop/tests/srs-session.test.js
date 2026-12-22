// One SRS session (app/srs/srs-session.js): radios to slots, PTT to packets, packets to the renderer.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createSrsSession, SHARED_INTERCOM_UNIT_ID } = require('../app/srs/srs-session');
const { createOwnGuids } = require('../app/srs/own-guids');
const { encodeVoicePacket, decodeVoicePacket } = require('../app/srs/voice-packet');
const { MsgType } = require('../app/srs/sync-message');

const G = '0123456789abcdefghijkl';
const OTHER = 'ZYXWVUTSRQPONMLKJIHGFE';

function rig() {
  const tcp = [], udp = [], timeouts = [];
  let made = 0; // our GUIDs: G for the first connection, then SECOND, ...
  const guids = createOwnGuids(() => (made++ === 0 ? G : `${made}`.padStart(22, 's')));
  const deps = {
    net: { createConnection() { const s = new EventEmitter(); s.written = []; s.write = (b) => s.written.push(JSON.parse(b)); s.destroy = () => s.emit('close'); tcp.push(s); return s; } },
    dgram: { createSocket() { const s = new EventEmitter(); s.sent = []; s.connect = (p, h, cb) => cb(); s.send = (b) => s.sent.push(Buffer.from(b)); s.close = () => {}; udp.push(s); return s; } },
    timers: { setTimeout: (fn) => { timeouts.push(fn); return fn; }, clearTimeout() {}, setInterval: () => ({}), clearInterval() {} },
    now: () => 0,
  };
  const states = [], rx = [];
  const s = createSrsSession({ host: 'srs', port: 5002, guids, name: 'VIPER CTL', onState: (x) => states.push(x), onRx: (x) => rx.push(x), deps });
  s.start();
  tcp[0].emit('connect');
  return { s, tcp, udp, states, rx, timeouts, echo: () => udp.at(-1).emit('message', Buffer.from(G)) };
}

const RADIOS = [
  { id: 'GUARD:UHF', mhz: 243, modulation: 'AM', label: 'Guard UHF' },
  { id: 'POSITION:p1:UHF', mhz: 251, modulation: 'AM', label: 'APP' },
  { id: 'POSITION:p1:VHF', mhz: 122.1, modulation: 'AM', label: 'APP VHF' },
  { id: 'MANUAL:1', mhz: 251, modulation: 'AM', label: 'spare' },
];

test('the radios go to SRS as slots, one per channel, named after the label', () => {
  const { s, tcp } = rig();
  s.setRadios(RADIOS);
  const msg = tcp[0].written.at(-1);
  assert.equal(msg.MsgType, MsgType.RADIO_UPDATE);
  const r = msg.Client.RadioInfo.radios;
  assert.deepEqual(r.slice(0, 4).map(x => x.freq), [243e6, 251e6, 122.1e6, 1]);
  assert.equal(r[1].Name, 'app');
  assert.equal(r[1].Model, 'crc');
  assert.equal(msg.Client.Name, 'VIPER CTL');
});

test('the voice socket opens when the sync link connects, and PTT is refused until UDP is ready', () => {
  const { s, udp, states, echo } = rig();
  assert.equal(udp.length, 1);
  s.setRadios(RADIOS);
  s.ptt(true, ['POSITION:p1:UHF']);
  assert.match(states.at(-1).error, /not ready/);
  assert.equal(s.txFrame(Buffer.from([1])), false);
  echo();
  s.ptt(true, ['POSITION:p1:UHF']);
  assert.equal(states.at(-1).error, null);
});

test('a group transmits each frame as one packet with all its frequencies, own GUID twice, count 0', () => {
  const { s, udp, tcp, states, echo } = rig();
  echo();
  s.setRadios(RADIOS);
  s.ptt(true, ['POSITION:p1:UHF', 'POSITION:p1:VHF', 'MANUAL:1']);
  assert.deepEqual(states.at(-1).txRadioIds, ['POSITION:p1:UHF', 'MANUAL:1', 'POSITION:p1:VHF']);
  assert.equal(tcp[0].written.at(-1).Client.RadioInfo.radioIndex, 1, 'the selected slot follows the key');
  s.txFrame(Buffer.from([7, 7])); s.txFrame(Buffer.from([8]));
  const sent = udp[0].sent.filter(b => b.length > 22).map(decodeVoicePacket);
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[0].frequencies, [251e6, 122.1e6]);
  assert.deepEqual([sent[0].packetNumber, sent[1].packetNumber], [1, 2]);
  assert.equal(sent[0].guid, G); assert.equal(sent[0].originalGuid, G); assert.equal(sent[0].retransmissionCount, 0);
  s.ptt(false);
  assert.equal(s.txFrame(Buffer.from([9])), false);
  assert.deepEqual(states.at(-1).txRadioIds, []);
});

test('a received packet goes to the renderer with every matching radio; an unmatched one is counted', () => {
  const { s, udp, rx, states, echo } = rig();
  echo();
  s.setRadios(RADIOS);
  const pkt = (freqs) => encodeVoicePacket({ audio: Buffer.from([1, 2]), frequencies: freqs, modulations: freqs.map(() => 0),
    encryptions: freqs.map(() => 0), unitId: 5, packetNumber: 3, retransmissionCount: 0, originalGuid: OTHER, guid: OTHER });
  udp[0].emit('message', pkt([251e6]));
  udp[0].emit('message', pkt([300e6]));
  assert.equal(rx.length, 1);
  assert.deepEqual(rx[0].header, { radioIds: ['POSITION:p1:UHF', 'MANUAL:1'], guid: OTHER, originalGuid: OTHER, packetNumber: 3, retransmissionCount: 0 });
  assert.deepEqual([...rx[0].opus], [1, 2]);
  s.setRadios(RADIOS);
  assert.equal(states.at(-1).unmatchedPackets, 1);
});

test('crc-sync\'s relay (ADR 0160): its copy of a pilot already heard plays once, our own voice relayed back not at all', () => {
  const { s, udp, rx, states, echo } = rig();
  echo();
  s.setRadios(RADIOS);
  const RELAY = 'R'.repeat(22);
  const pkt = (hz, o) => encodeVoicePacket({ audio: Buffer.from([1]), frequencies: [hz], modulations: [0], encryptions: [0],
    unitId: 1, packetNumber: 9, retransmissionCount: 0, originalGuid: OTHER, guid: OTHER, ...o });
  udp[0].emit('message', pkt(251e6));
  udp[0].emit('message', pkt(122.1e6, { guid: RELAY, retransmissionCount: 1 }));
  assert.equal(rx.length, 1, 'the relay\'s copy on the other frequency is dropped');
  udp[0].emit('message', pkt(122.1e6, { guid: RELAY, retransmissionCount: 1, packetNumber: 10 }));
  assert.equal(rx.length, 2, 'a packet heard only through the relay plays');
  udp[0].emit('message', pkt(122.1e6, { guid: RELAY, retransmissionCount: 1, originalGuid: G }));
  assert.equal(rx.length, 2, 'our own voice, relayed onto a frequency we hear, is no echo');
  s.setRadios(RADIOS);
  assert.equal(states.at(-1).duplicatePackets, 1);
});

test('more than 88 channels: the rest is an error in the state', () => {
  const { s, states } = rig();
  s.setRadios(Array.from({ length: 89 }, (_, i) => ({ id: `M${i}`, mhz: 250 + i })));
  assert.match(states.at(-1).error, /88 channels; not tuned: M88/);
});

test('intercom: the unit id follows setIntercomUnit into RADIO_UPDATE and packets; the client list is in the state', () => {
  const { s, tcp, udp, states, echo } = rig();
  echo();
  s.setRadios([{ id: 'IC', mhz: 0, modulation: 'INTERCOM', label: 'Intercom' }, ...RADIOS]);
  tcp[0].emit('data', Buffer.from(JSON.stringify({ MsgType: MsgType.SYNC, Clients: [
    { ClientGuid: OTHER, Name: 'Viper 1-1', RadioInfo: { unitId: 4242 } },
    { ClientGuid: 'x'.repeat(22), Name: 'spectator', RadioInfo: { unitId: 0 } },
    { ClientGuid: G, Name: 'us', RadioInfo: { unitId: 1 } }] }) + '\n'));
  assert.deepEqual(states.at(-1).srsClients, [{ name: 'Viper 1-1', unitId: 4242 }]);
  s.setIntercomUnit(4242);
  const ri = tcp[0].written.at(-1).Client.RadioInfo;
  assert.equal(ri.unitId, 4242);
  assert.equal(ri.radios[0].modulation, 2);
  assert.equal(ri.radios[0].IntercomUnitId, 4242);
  assert.equal(ri.radios[1].IntercomUnitId, 0);
  s.ptt(true, ['IC']); s.txFrame(Buffer.from([1]));
  const p = decodeVoicePacket(udp[0].sent.at(-1));
  assert.deepEqual([p.unitId, p.frequencies, p.modulations], [4242, [100], [2]]);
  tcp[0].emit('data', Buffer.from(JSON.stringify({ MsgType: MsgType.CLIENT_DISCONNECT, Client: { ClientGuid: OTHER } }) + '\n'));
  assert.deepEqual(states.at(-1).srsClients, []);
  s.setIntercomUnit(null);
  assert.equal(states.at(-1).unitId, SHARED_INTERCOM_UNIT_ID);
});

test('intercom: the shared unit is SRS\'s own for clients outside DCS, 100000001 (UnitIdOffset + intercom 1)', () => {
  const { s, tcp, udp, echo } = rig();
  assert.equal(SHARED_INTERCOM_UNIT_ID, 100000001);
  echo();
  s.setRadios([{ id: 'IC', mhz: 0, modulation: 'INTERCOM', label: 'Intercom' }]);
  const ri = tcp[0].written.at(-1).Client.RadioInfo;
  assert.deepEqual([ri.unitId, ri.radios[0].IntercomUnitId], [100000001, 100000001]);
  s.ptt(true, ['IC']); s.txFrame(Buffer.from([1]));
  assert.equal(decodeVoicePacket(udp[0].sent.at(-1)).unitId, 100000001);
});

// ── More than eleven channels: further connections (docs/adr/0195) ───────────

const SECOND = '2'.padStart(22, 's');
const MANY = Array.from({ length: 14 }, (_, i) => ({ id: `R${i}`, mhz: 250 + i, modulation: 'AM', label: `P${i}` }));
const voice = (sock) => sock.sent.filter(b => b.length > 22).map(decodeVoicePacket);
const packet = (freqs, o) => encodeVoicePacket({ audio: Buffer.from([1]), frequencies: freqs, modulations: freqs.map(() => 0),
  encryptions: freqs.map(() => 0), unitId: 5, packetNumber: 3, retransmissionCount: 0, originalGuid: OTHER, guid: OTHER, ...o });

/** Two connections, both ready: tcp[0]/udp[0] with R0 to R10, tcp[1]/udp[1] with R11 to R13. */
function twoConnections(radios = MANY) {
  const r = rig();
  r.echo();
  r.s.setRadios(radios);
  r.tcp[1].emit('connect');
  r.echo();
  return r;
}

test('14 radios: two connections with 11 and 3 radios, named "X" and "X 2", two GUIDs', () => {
  const { tcp, states } = twoConnections();
  assert.equal(tcp.length, 2);
  const clients = tcp.map(t => t.written.at(-1).Client);
  assert.deepEqual(clients.map(c => c.Name), ['VIPER CTL', 'VIPER CTL 2']);
  assert.deepEqual(clients.map(c => c.ClientGuid), [G, SECOND]);
  const tuned = clients.map(c => c.RadioInfo.radios.filter(r => r.freq > 1).map(r => r.freq / 1e6));
  assert.deepEqual(tuned, [MANY.slice(0, 11).map(r => r.mhz), MANY.slice(11).map(r => r.mhz)]);
  assert.deepEqual([states.at(-1).connected, states.at(-1).udpReady, states.at(-1).error], [true, true, null]);
});

test('a group on both transmits one packet with every frequency, on the first connection only', () => {
  const { s, udp, states } = twoConnections();
  s.ptt(true, MANY.map(r => r.id));
  s.txFrame(Buffer.from([7]));
  assert.equal(voice(udp[1]).length, 0);
  const [p, ...rest] = voice(udp[0]);
  assert.equal(rest.length, 0);
  assert.deepEqual(p.frequencies, MANY.map(r => r.mhz * 1e6));
  assert.deepEqual([p.guid, p.originalGuid], [G, G]);
  assert.deepEqual(states.at(-1).txRadioIds, MANY.map(r => r.id));
});

test('our packet arriving on the other connection is dropped; so is the relay\'s copy of it', () => {
  const { udp, rx } = twoConnections();
  udp[1].emit('message', packet([261e6], { originalGuid: G, guid: G }));
  udp[1].emit('message', packet([262e6], { originalGuid: G, guid: 'R'.repeat(22), retransmissionCount: 1 }));
  udp[0].emit('message', packet([250e6], { originalGuid: SECOND, guid: SECOND }));
  assert.equal(rx.length, 0);
});

test('a pilot\'s packet on two connections plays once and lights every radio it matches', () => {
  const { s, udp, rx, states } = twoConnections();
  udp[1].emit('message', packet([250e6, 263e6]));
  udp[0].emit('message', packet([250e6, 263e6]));
  assert.equal(rx.length, 1);
  assert.deepEqual(rx[0].header.radioIds, ['R0', 'R13'], 'also the radio that sits on the other connection');
  s.setRadios(MANY);
  assert.equal(states.at(-1).duplicatePackets, 1);
});

test('the unit id is on the connection with the intercom only; intercom packets still carry it', () => {
  const { s, tcp, udp } = twoConnections([...MANY, { id: 'IC', mhz: 0, modulation: 'INTERCOM', label: 'Intercom' }]);
  const infos = () => tcp.map(t => t.written.at(-1).Client.RadioInfo);
  assert.deepEqual(infos().map(i => i.unitId), [SHARED_INTERCOM_UNIT_ID, 0]);
  assert.equal(infos()[0].radios[0].modulation, 2);
  s.setIntercomUnit(4242);
  assert.deepEqual(infos().map(i => i.unitId), [4242, 0]);
  s.ptt(true, ['IC']);
  s.txFrame(Buffer.from([1]));
  assert.deepEqual([voice(udp[0]).at(-1).unitId, voice(udp[0]).at(-1).modulations], [4242, [2]]);
});

test('second connection down: connected, error names its radios, a group still goes out on every frequency', () => {
  const { s, tcp, udp, states } = twoConnections();
  tcp[1].emit('close');
  assert.equal(states.at(-1).connected, true);
  assert.equal(states.at(-1).udpReady, true);
  assert.equal(states.at(-1).error, 'not receiving P11, P12, P13: not connected to SRS');
  s.ptt(true, MANY.map(r => r.id));
  s.txFrame(Buffer.from([7]));
  assert.equal(voice(udp[0])[0].frequencies.length, 14);
  s.ptt(false);
  assert.match(states.at(-1).error, /^not receiving P11/, 'still said after the call');
});

test('first connection drops with the key down: the next frame goes out on the second, the numbers go on', () => {
  const { s, tcp, udp, states } = twoConnections();
  s.ptt(true, ['R0', 'R13']);
  s.txFrame(Buffer.from([1]));
  tcp[0].emit('close');
  assert.equal(s.txFrame(Buffer.from([2])), true);
  const p = voice(udp[1])[0];
  assert.deepEqual([p.packetNumber, p.guid, p.originalGuid, p.frequencies], [2, SECOND, SECOND, [250e6, 263e6]]);
  assert.deepEqual(states.at(-1).txRadioIds, ['R0', 'R13']);
});

test('it comes back with the key still down: the call stays where it is', () => {
  const { s, tcp, udp, timeouts, echo } = twoConnections();
  s.ptt(true, ['R0']);
  tcp[0].emit('close');
  s.txFrame(Buffer.from([1]));
  timeouts.at(-1)();
  tcp[2].emit('connect');
  echo();
  s.txFrame(Buffer.from([2]));
  assert.deepEqual(voice(udp[1]).map(p => p.packetNumber), [1, 2]);
  s.ptt(false);
  s.ptt(true, ['R0']);
  s.txFrame(Buffer.from([3]));
  assert.deepEqual(voice(udp[2]).map(p => [p.packetNumber, p.guid]), [[3, G]], 'the next call is the first connection\'s again');
});

test('all down: not connected, transmission refused as today', () => {
  const { s, tcp, states } = twoConnections();
  tcp[0].emit('close');
  tcp[1].emit('close');
  assert.deepEqual([states.at(-1).connected, states.at(-1).udpReady, states.at(-1).error], [false, false, null]);
  s.ptt(true, ['R0']);
  assert.match(states.at(-1).error, /not ready/);
  assert.equal(s.txFrame(Buffer.from([1])), false);
});

test('both connections fill one client list, none of ours in it, empty when all are down', () => {
  const { tcp, states } = twoConnections();
  const say = (t, ...clients) => t.emit('data', Buffer.from(`${JSON.stringify({ MsgType: MsgType.SYNC, Clients: clients })}\n`));
  const pilot = { ClientGuid: OTHER, Name: 'Viper 1-1', RadioInfo: { unitId: 4242 } };
  say(tcp[0], pilot, { ClientGuid: SECOND, Name: 'us', RadioInfo: { unitId: 7 } });
  say(tcp[1], pilot, { ClientGuid: G, Name: 'us', RadioInfo: { unitId: 7 } });
  assert.deepEqual(states.at(-1).srsClients, [{ name: 'Viper 1-1', unitId: 4242 }]);
  tcp[0].emit('close');
  assert.equal(states.at(-1).srsClients.length, 1, 'the other connection still hears the server');
  tcp[1].emit('close');
  assert.deepEqual(states.at(-1).srsClients, []);
});

test('setName sends one RADIO_UPDATE with the new name on each connection and opens no socket', () => {
  const { s, tcp, udp } = twoConnections();
  const before = tcp.map(t => t.written.length);
  s.setName('CRC LC');
  assert.deepEqual(tcp.map((t, i) => t.written.slice(before[i]).map(m => [m.MsgType, m.Client.Name])),
    [[[MsgType.RADIO_UPDATE, 'CRC LC']], [[MsgType.RADIO_UPDATE, 'CRC LC 2']]]);
  assert.equal(udp.length, 2);
  s.setName('CRC LC');
  assert.equal(tcp[0].written.length, before[0] + 1, 'the same name again sends nothing');
});
