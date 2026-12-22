// The other clients on the SRS server, for the intercom picker (app/srs/srs-client-list.js), and our own GUIDs.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createClientList } = require('../app/srs/srs-client-list');
const { createOwnGuids } = require('../app/srs/own-guids');
const { MsgType } = require('../app/srs/sync-message');

const client = (guid, name, unitId) => ({ ClientGuid: guid, Name: name, ...(unitId === undefined ? {} : { RadioInfo: { unitId } }) });
const newList = () => createClientList({ isOwn: (g) => g === 'own' });

test('the same message twice changes the list once; our own clients and those without a unit are left out', () => {
  const l = newList();
  const m = { MsgType: MsgType.SYNC, Clients: [client('b', 'Viper 2', 2), client('a', 'Viper 1', 1), client('own', 'CRC 2', 9), client('s', 'spectator', 0)] };
  assert.equal(l.heard(m), true);
  assert.equal(l.heard(m), false);
  assert.deepEqual(l.list(), [{ name: 'Viper 1', unitId: 1 }, { name: 'Viper 2', unitId: 2 }]);
});

test('a message without radios keeps the unit id', () => {
  const l = newList();
  l.heard({ MsgType: MsgType.RADIO_UPDATE, Client: client('a', 'Viper 1', 42) });
  assert.equal(l.heard({ MsgType: MsgType.UPDATE, Client: client('a', 'Viper 1') }), false);
  assert.equal(l.heard({ MsgType: MsgType.UPDATE, Client: client('a', 'Viper 9') }), true);
  assert.deepEqual(l.list(), [{ name: 'Viper 9', unitId: 42 }]);
});

test('a client that leaves, and clear', () => {
  const l = newList();
  l.heard({ MsgType: MsgType.SYNC, Clients: [client('a', 'A', 1), client('b', 'B', 2)] });
  assert.equal(l.heard({ MsgType: MsgType.CLIENT_DISCONNECT, Client: client('a', 'A') }), true);
  assert.deepEqual(l.list(), [{ name: 'B', unitId: 2 }]);
  assert.equal(l.clear(), true);
  assert.equal(l.clear(), false);
  assert.deepEqual(l.list(), []);
});

test('our GUIDs: one for the app run, a new one each time a further connection opens, all known as ours', () => {
  const own = createOwnGuids();
  const a = own.fresh(), b = own.fresh();
  assert.equal(new Set([own.app, a, b]).size, 3);
  assert.ok([own.app, a, b].every(own.has));
  assert.equal(own.has('x'.repeat(22)), false);
});
