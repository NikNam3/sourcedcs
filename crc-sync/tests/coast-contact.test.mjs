// A coasting track on the feed (src/surveillance/coast-contact.js, ws-hub.js; docs/adr/0213): sent as a contact of its own to the
// ATC scopes with one of its radars, every second anew, and gone when it is over.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import WsHub from '../src/ws-hub.js';
import TrackStore from '../src/tracks.js';
import CollaborativeStore from '../src/collab-store.js';
import { fakeWs } from './helpers/ws.mjs';

const { coastContactsFor, COAST_KEYS } = await import('../src/surveillance/coast-contact.js');

const COASTING = { id: 'cst:f1', at: 5000, lat: 37, lon: 35, target: '7', radarIds: new Set(['r1', 'r2']), callsign: 'VIPER11', type: 'F-16C_50' };
const session = (radars, conflictAlert = true) => ({ coverage: { conflictAlert }, radarById: new Map(radars.map(id => [id, { id }])) });

test('to an ATC scope with one of its radars, without a code or an altitude', () => {
  const wire = coastContactsFor([COASTING], session(['r2'])).get('cst:f1');
  assert.deepEqual(Object.keys(wire).sort(), [...COAST_KEYS].sort());
  assert.deepEqual([wire.label.callsign, wire.coast, wire.ssr, wire.altitude, wire.scheme], ['VIPER11', '7', null, null, 'ATC']);
  assert.equal(coastContactsFor([COASTING], session(['r9'])).size, 0, 'another Facility\'s track');
  assert.equal(coastContactsFor([COASTING], session(['r1'], false)).size, 0, 'no ATC Position');
});

test('the hub sends it with the picture, again when it moved, and says when it is gone', () => {
  let coasting = [COASTING];
  const radar = { id: 'r1', caps: { ssr: true }, sweepMs: 2000 };
  const picture = { illuminated: () => new Map(), radars: () => [radar], coasting: () => coasting,
    coverageFor: () => ({ radars: [radar], radarIds: new Set(['r1']), signedOnPositions: [], radarBearingPositions: ['P1'], conflictAlert: true }) };
  const hub = new WsHub({ trackStore: new TrackStore(), collabStore: new CollaborativeStore(), picture });
  const ws = fakeWs();
  hub._onConnect(ws, { crcUser: { name: 'one' } });
  const [, own] = [...hub._sessions][0];
  const last = () => ws.sent.map(m => (typeof m === 'string' ? JSON.parse(m) : m)).filter(m => ['snapshot', 'delta'].includes(m.type)).at(-1);
  assert.deepEqual(last().tracks.map(t => t.id), ['cst:f1']);
  coasting = [{ ...COASTING, at: 6000, lat: 37.1 }];
  hub._tick(ws, own);
  assert.deepEqual(last().updated.map(t => [t.id, t.lat]), [['cst:f1', 37.1]]);
  coasting = [];
  hub._tick(ws, own);
  assert.deepEqual(last().gone, ['cst:f1']);
});
