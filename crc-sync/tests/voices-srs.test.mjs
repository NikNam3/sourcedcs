// The simulated pilots, the linked-frequency relay and controllers as clients of one SRS server (docs/adr/0196, 0160). The
// server is the in-memory one of crc-desktop's tests, which routes as the real one does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { voicesKit } from './helpers/voices-kit.mjs';

const require = createRequire(import.meta.url);
const { createSrsRouter } = require('../../crc-desktop/tests/helpers/srs-router.js');
const { createRelaySrsClient } = require('../src/radio/relay-srs-client.js');
const { createRelayService } = require('../src/radio/relay-service.js');

const WEST = 'CTR_WEST';
const SERVER = { host: 'srs.test', port: 5002, coalition: 2 };

async function onOneServer({ links }) {
  const router = createSrsRouter();
  const client = (on, name) => createRelaySrsClient({ ...SERVER, name, deps: router.deps, ...on });
  const relay = createRelayService({ endpoint: SERVER, ownCoalition: 3, deliver() {}, createConnection: (on) => client(on) });
  if (links) relay.setGroups('a controller', [{ id: 'g', channels: links }]);
  const heardOn = Object.fromEntries(['120300:AM', '251000:AM', '277800:AM'].map((channel) => {
    const packets = [];
    const c = client({ onPacket: (p) => packets.push(p) }, `on ${channel}`);
    c.setChannels([channel]);
    return [channel, { packets, client: c }];
  }));
  const k = voicesKit({ createConnection: (on) => client(on, 'CRC PILOTS') });
  k.signOn(WEST);
  const id = k.fly({ callsign: 'THY643', pos: WEST, route: ['WESTA', 'WESTB'], at: { lat: 35, lon: 27 } });
  const pass = (s, each = () => {}) => k.pass(s, () => { each(); router.run(); });
  await pass(4);
  return { ...k, id, router, relay, pass, packetsOn: (channel) => heardOn[channel].packets, client: (channel) => heardOn[channel].client };
}

test('the relay hears a pilot\'s call and brings it to the linked frequency once, without a loop', async () => {
  const k = await onOneServer({ links: ['120300:AM', '251000:AM'] });
  assert.ok(k.router.names().includes('CRC PILOTS') && k.router.names().includes('CRC RELAY'));
  k.type(WEST, k.id, '370');
  await k.pass(6);
  const [vhf, uhf] = [k.packetsOn('120300:AM'), k.packetsOn('251000:AM')];
  assert.equal(vhf.length, 3, 'three frames, each once');
  assert.deepEqual(uhf.map(p => p.packetNumber), vhf.map(p => p.packetNumber));
  assert.deepEqual([vhf[0].retransmissionCount, uhf[0].retransmissionCount], [0, 1]);
  assert.equal(uhf[0].originalGuid, vhf[0].guid, 'one voice for who hears both');
  assert.equal(k.relay.relayedPackets(), 3);
  assert.deepEqual(k.packetsOn('277800:AM'), []);
});

test('without a link it stays on its own frequency', async () => {
  const k = await onOneServer({ links: null });
  k.type(WEST, k.id, '370');
  await k.pass(6);
  assert.deepEqual([k.packetsOn('120300:AM').length, k.packetsOn('251000:AM').length, k.relay.relayedPackets()], [3, 0, 0]);
});

test('a controller speaking on a linked frequency holds the pilot\'s call back', async () => {
  const k = await onOneServer({ links: ['120300:AM', '251000:AM'] });
  k.type(WEST, k.id, '370');
  const uhf = k.client('251000:AM');
  let n = 0;
  await k.pass(6, () => { // every quarter second
    const p = { audio: Buffer.from([9]), frequencies: [251_000_000], modulations: [0], encryptions: [0], unitId: 5, packetNumber: n += 1, retransmissionCount: 0, originalGuid: uhf.guid, guid: uhf.guid };
    uhf.send(p);
  });
  const calls = () => k.packetsOn('120300:AM').filter(p => p.audio.length !== 1 || p.audio[0] !== 9);
  assert.deepEqual(calls(), []);
  await k.pass(4);
  assert.equal(calls().length, 3);
});

test('no pilot with a human: no connection to SRS', async () => {
  const k = await onOneServer({ links: null });
  k.signOff(WEST);
  await k.pass(2);
  assert.ok(!k.router.names().includes('CRC PILOTS'));
});
