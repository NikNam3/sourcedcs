// A controller with more radios than one SRS client has (docs/adr/0195): real sessions, crc-sync's real relay and pilots
// on one SRS server in memory (helpers/srs-router.js).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createSrsRouter } = require('./helpers/srs-router');
const { createSrsSession } = require('../app/srs/srs-session');
const { createSrsConnection } = require('../app/srs/srs-connection');
const { createOwnGuids } = require('../app/srs/own-guids');
const { radioInfoDict } = require('../app/srs/sync-message');
const { createRelayService } = require('../../crc-sync/src/radio/relay-service');
const { createRelaySrsClient } = require('../../crc-sync/src/radio/relay-srs-client');

const MANY = Array.from({ length: 14 }, (_, i) => ({ id: `R${i}`, mhz: 250 + i, modulation: 'AM', label: `P${i}` }));
const INTERCOM = { id: 'IC', mhz: null, modulation: 'INTERCOM', label: 'INTERCOM' };
const ids = (radios) => radios.map(r => r.id);
const channels = (radios) => radios.map(r => `${r.mhz * 1000}:AM`);

function world() {
  const srs = createSrsRouter();
  const at = { host: 'srs', port: 5002, deps: srs.deps };

  function controller(name, radios) {
    const rx = [], states = [];
    const s = createSrsSession({ ...at, name, guids: createOwnGuids(), onState: (x) => states.push(x), onRx: (x) => rx.push(x.header) });
    s.start();
    s.setRadios(radios);
    srs.run();
    return { s, rx, state: () => states.at(-1), say(radioIds) {
      s.ptt(true, radioIds);
      assert.equal(s.txFrame(Buffer.from([1])), true);
      s.ptt(false);
      srs.run();
    } };
  }

  /** A stock SRS client: it plays what it is sent, each packet as often as it comes. */
  function pilot(letter, ...mhz) {
    const heard = [];
    const guid = letter.repeat(22);
    const conn = createSrsConnection({
      ...at, guid, getName: () => `Pilot ${letter}`, coalition: 2, onState() {}, onPacket: (p) => heard.push(p),
      radioInfo: (keys) => radioInfoDict({ radios: keys.map(k => ({ hz: Number(k) * 1e6, modulation: 0, name: k })), unit: letter, unitId: 5000, selected: 0 }),
    });
    conn.setChannels(mhz.map(String));
    srs.run();
    return { heard, say(onMhz, packetNumber) {
      assert.equal(conn.send({ audio: Buffer.from([2]), frequencies: [onMhz * 1e6], modulations: [0], encryptions: [0], unitId: 5000,
        packetNumber, retransmissionCount: 0, originalGuid: guid, guid }), true);
      srs.run();
    } };
  }

  /** crc-sync's relay, with one link group per list of radios. */
  function relay(...groups) {
    const r = createRelayService({ endpoint: { host: 'srs', port: 5002 }, ownCoalition: 3, deliver() {}, now: () => 0,
      createConnection: (c) => createRelaySrsClient({ ...at, coalition: 2, ...c }) });
    groups.forEach((radios, i) => r.setGroups(`session ${i}`, [{ id: 'g', channels: channels(radios) }]));
    srs.run();
    return r;
  }
  return { srs, controller, pilot, relay };
}

test('a pilot tuned to a frequency of each connection hears the controller once, and the controller hears nothing', () => {
  const w = world();
  const a = w.controller('CRC A', MANY);
  const p = w.pilot('p', 250, 263);
  const q = w.pilot('q', 263);
  assert.deepEqual(w.srs.names().filter(n => n.startsWith('CRC')), ['CRC A', 'CRC A 2']);
  a.say(ids(MANY));
  assert.equal(p.heard.length, 1);
  assert.equal(q.heard.length, 1, 'the sending connection is not tuned to 263');
  assert.equal(p.heard[0].frequencies.length, 14);
  assert.equal(a.rx.length, 0);
});

test('the same with the relay on and a second controller whose group overlaps', () => {
  const w = world();
  const other = [MANY[13], { id: 'X', mhz: 310, modulation: 'AM', label: 'X' }];
  const a = w.controller('CRC A', MANY);
  const b = w.controller('CRC B', other);
  const relay = w.relay(MANY, other);
  const p = w.pilot('p', 250, 263);
  const q = w.pilot('q', 310);
  a.say(ids(MANY));
  assert.deepEqual([relay.relayedPackets(), p.heard.length, q.heard.length, a.rx.length, b.rx.length], [1, 1, 1, 0, 1]);
  b.say(['X']);
  assert.deepEqual([relay.relayedPackets(), p.heard.length, q.heard.length, a.rx.length, b.rx.length], [2, 2, 2, 1, 1],
    'b hears 263 too, where the relay put its own voice');
});

test('a pilot heard directly and through the relay, on two connections, plays once', () => {
  const w = world();
  const a = w.controller('CRC A', MANY);
  const relay = w.relay(MANY);
  const p = w.pilot('p', 250);
  const q = w.pilot('q', 263);
  p.say(250, 1);
  assert.equal(relay.relayedPackets(), 1);
  assert.equal(q.heard.length, 1);
  assert.equal(p.heard.length, 0);
  assert.deepEqual(a.rx.map(h => [h.packetNumber, h.radioIds]), [[1, ['R0']]]);
});

test('two controllers with 14 radios each talk on the shared intercom, once', () => {
  const w = world();
  const a = w.controller('CRC A', [...MANY, INTERCOM]);
  const b = w.controller('CRC B', [...MANY, INTERCOM]);
  a.say(['IC']);
  assert.deepEqual(b.rx.map(h => h.radioIds), [['IC']]);
  assert.equal(a.rx.length, 0);
  b.say(['IC']);
  assert.deepEqual([a.rx.length, b.rx.length], [1, 1]);
  assert.deepEqual(b.state().srsClients.map(c => c.name), ['CRC A'], 'once in the intercom picker, not once per connection');
});

test('the voice ping overtakes the SYNC: the new connection still hears the next packet', () => {
  const w = world();
  const a = w.controller('CRC A', MANY.slice(0, 11));
  const p = w.pilot('p', 263);
  assert.equal(w.srs.strangers(), 0);
  w.srs.holdSync();
  a.s.setRadios(MANY);
  w.srs.run();
  assert.equal(w.srs.strangers(), 1, 'greeted before the server knew it');
  w.srs.releaseSync();
  w.srs.run();
  p.say(263, 1);
  assert.deepEqual(a.rx.map(h => h.radioIds), [['R13']]);
});

test('from 14 radios to 9 and back while a pilot talks: every packet once, but for those in flight at a move', () => {
  const w = world();
  const a = w.controller('CRC A', MANY);
  const p = w.pilot('p', 263);
  p.say(263, 1);
  a.s.setRadios(MANY.slice(5));
  p.say(263, 2); // sent before the server has handled the move
  assert.deepEqual(w.srs.names().filter(n => n.startsWith('CRC')), ['CRC A']);
  p.say(263, 3);
  a.s.setRadios(MANY);
  p.say(263, 4);
  assert.deepEqual(w.srs.names().filter(n => n.startsWith('CRC')), ['CRC A', 'CRC A 2']);
  p.say(263, 5);
  assert.deepEqual(a.rx.map(h => h.packetNumber), [1, 2, 3, 4, 5]);
  assert.ok(a.rx.every(h => h.radioIds[0] === 'R13'));
});
