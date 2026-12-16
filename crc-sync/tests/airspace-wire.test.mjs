// The airspace messages (AIRSPACE-PLAN.md "Shapes"): a snapshot, then deltas to the sessions whose view changed, and a change with its ack.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import WsHub from '../src/ws-hub.js';
import TrackStore from '../src/tracks.js';
import CollaborativeStore from '../src/collab-store.js';
import crcLog from '../src/log.js';
import { fakeWs } from './helpers/ws.mjs';
import { withPaths, APP_PATHS } from './helpers/with-paths.mjs';
import { msl, AREAS, THEATER } from './helpers/airspaces.mjs';
import { airspaceKit, booked, as, entered } from './helpers/airspace-kit.mjs';
import { fakeAirspaceSot, settled } from './helpers/fake-airspace-sot.mjs';

const require = createRequire(import.meta.url);
const { createAirspaceWire } = require('../src/airspace/wire.js');
const { createApp } = require('../src/app.js');

const LOW = { floor: msl(5000), ceiling: msl(15000) };
async function wireKit(d) {
  const k = await airspaceKit(d);
  const wire = createAirspaceWire({ areas: k.areas, changes: k.changes, hatsOf: k.deps.hatsOf, world: () => k.store.world(),
    pointOf: (id) => k.points.get(id) ?? null, clock: k.deps.clock, wallClock: k.deps.wallClock });
  return { ...k, wire };
}
const msg = (change, clientMutationId = 'm1') => ({ type: 'airspace-change', version: 1, clientMutationId, change });

test('a snapshot first, then nothing until something of it changes', async () => {
  const k = await wireKit({ bookings: [booked('lo', LOW, '1800', '1930')] });
  const ops = as('OPS');
  const first = k.wire.frameFor(ops);
  assert.deepEqual([first.type, first.version, first.state, first.rows.length], ['airspace-snapshot', 1, 'OK', 1]);
  assert.equal(k.wire.frameFor(ops), null);
  k.t.now += 60000; k.t.wall += 60000;
  assert.equal(k.wire.frameFor(ops), null, 'time alone changes nothing');
});

test('a booking that ends is a delta of rows and words, without the areas', async () => {
  const k = await wireKit({ bookings: [booked('lo', LOW, '1800', '1930')] });
  const ops = as('OPS');
  k.wire.snapshotFor(ops);
  k.t.now += 3600_000; k.t.wall += 3600_000;
  const delta = k.wire.frameFor(ops);
  assert.deepEqual(Object.keys(delta).sort(), ['rows', 'state', 'type', 'version', 'words']);
  assert.equal(delta.type, 'airspace-delta');
  assert.deepEqual(delta.rows, []);
  assert.deepEqual(delta.words.MOAE, ['HOT']);
});

test('signing on and a changed definition send the whole again, to that session only', async () => {
  const k = await wireKit();
  const [one, two] = [as('OPS'), as('GC')];
  for (const s of [one, two]) k.wire.snapshotFor(s);
  two.hats = ['CTR'];
  assert.equal(k.wire.frameFor(one), null);
  assert.equal(k.wire.frameFor(two).areas.find(a => a.id === 'MOAE').mayChange, true);
  k.sot.set((d) => { d.areas.find(a => a.airspaceId === 'MOAE').name = 'MOA EAST 2'; });
  await settled();
  for (const s of [one, two]) assert.equal(k.wire.frameFor(s).type, 'airspace-snapshot');
});

test('the SOT away is told to everyone', async () => {
  const k = await wireKit();
  const [one, two] = [as('OPS'), as('GC')];
  for (const s of [one, two]) k.wire.snapshotFor(s);
  k.sot.away();
  await settled();
  await k.airspace.refreshBookings();
  for (const s of [one, two]) assert.equal(k.wire.frameFor(s).state, 'OLD');
});

test('a change is made and acked, and the next frame has it', async () => {
  const k = await wireKit();
  const ops = as('OPS');
  k.wire.snapshotFor(ops);
  assert.equal(k.wire.handles('airspace-change'), true);
  assert.equal(k.wire.handles('flight-entry'), false);
  assert.deepEqual(await k.wire.handle(ops, msg({ kind: 'line', text: 'MOAE HOT 050B150 COLD @2015' })), { version: 1, type: 'airspace-ack', clientMutationId: 'm1', ok: true });
  assert.deepEqual(k.wire.frameFor(ops).rows.map(r => [r.airspaceId, r.hot, r.block, r.end]), [['MOAE', true, '5000–FL150', '2015']]);
});

test('a refusal comes with its code as the flight acks have it', async () => {
  const k = await wireKit();
  assert.deepEqual(await k.wire.handle(as('GC'), msg({ kind: 'line', text: 'MOAE HOT' })),
    { version: 1, type: 'airspace-ack', clientMutationId: 'm1', ok: false, refusal: { code: 'NOT_YOURS', by: ['OPS', 'CTR'] } });
});

test('a message sent again is answered as before and done once, while it is under way too', async () => {
  const k = await wireKit();
  const ops = as('OPS');
  const acks = await Promise.all([1, 2].map(() => k.wire.handle(ops, msg({ kind: 'line', text: 'MOAE HOT' }))));
  acks.push(await k.wire.handle(ops, msg({ kind: 'line', text: 'MOAE HOT' })));
  assert.deepEqual(acks.map(a => a.ok), [true, true, true]);
  assert.equal(k.sot.sent.length, 1);
});

const MALFORMED = [
  ['no version', { version: undefined }], ['no id', { clientMutationId: '' }], ['a key too many', { hat: 'OPS' }], ['no change', { change: undefined }],
  ['an unknown kind', { change: { kind: 'toString' } }], ['no text', { change: { kind: 'line' } }], ['a number for text', { change: { kind: 'end', bookingId: 'lo', text: 1900 } }],
  ['a long line', { change: { kind: 'line', text: 'x'.repeat(201) } }], ['a key too many in it', { change: { kind: 'cold', bookingId: 'lo', text: '' } }],
  ['no booking', { change: { kind: 'cold' } }], ['an object for a callsign', { change: { kind: 'callsign', bookingId: 'lo', from: {}, to: null } }],
];
for (const [what, over] of MALFORMED) {
  test(`a malformed change is refused and does nothing: ${what}`, async () => {
    const k = await wireKit({ bookings: [booked('lo', LOW, '1800', '1930')] });
    const ack = await k.wire.handle(as('OPS'), { ...msg({ kind: 'cold', bookingId: 'lo' }), ...over });
    assert.equal(ack.ok, false);
    assert.equal(ack.refusal.code, 'BAD_ARGS');
    assert.deepEqual(k.sot.sent, []);
  });
}

test('a flight let in is in the next frame', async () => {
  const k = await wireKit({ bookings: [booked('lo', LOW, '1800', '1930')] });
  const gc = as('GC');
  k.wire.snapshotFor(gc);
  entered(k, k.make('VIPER11'), 'MOAE', 'lo');
  assert.deepEqual(k.wire.frameFor(gc).rows[0].callsigns.map(c => c.callsign), ['VIPER11']);
});

test('the hub sends what changed to everyone before the ack to the sender', async () => {
  const k = await wireKit();
  const hub = new WsHub({ trackStore: new TrackStore(), collabStore: new CollaborativeStore(), airspaceWire: k.wire });
  const [ops, gc] = [as('OPS'), as('GC')].map(session => ({ session, ws: fakeWs() }));
  for (const { session, ws } of [ops, gc]) { hub._sessions.set(ws, session); k.wire.snapshotFor(session); }
  hub._onMessage(ops.ws, ops.session, JSON.stringify(msg({ kind: 'line', text: 'MOAE HOT' })));
  await settled();
  assert.deepEqual(ops.ws.sent.map(m => m.type), ['airspace-delta', 'airspace-ack']);
  assert.deepEqual(gc.ws.sent.map(m => m.type), ['airspace-delta']);
});

test('createApp puts it together: a session signed on as OPS reads and changes the areas', async (t) => {
  const cap = crcLog.capture();
  const paths = withPaths('airspace-app-', APP_PATHS, { stateDir: true, shippedConfig: true });
  t.after(() => { cap.stop(); paths.restore(); });
  const sot = fakeAirspaceSot({ areas: AREAS });
  const grpcClient = Object.assign(new EventEmitter(), { getWeather: () => ({}), evalLua: async () => null, getAptWeather: async () => ({}) });
  const app = createApp({ env: paths.env, sot, grpcClient, srsClient: new EventEmitter() });
  app.theaterContext.setMission({ theatre: THEATER });
  const ws = fakeWs();
  const session = { controllerId: 'REAPER', who: 'REAPER', coverage: { signedOnPositions: [] } };
  app.wsHub._sessions.set(ws, session);
  app.airspace.start(sot);
  t.after(() => app.airspace.stop());
  await settled();
  app.efsp.handleMessage(session, { type: 'efsp-set-positions', facilityId: 'INCIRLIK', signedOn: ['OPS'] });
  app.tickers.find(x => x.name === 'airspace').tick();
  app.wsHub._onMessage(ws, session, JSON.stringify(msg({ kind: 'line', text: 'MOAE HOT' })));
  await settled();
  assert.equal(ws.of('airspace-snapshot').at(-1).areas.length, AREAS.length);
  assert.deepEqual(ws.sent.at(-1), { version: 1, type: 'airspace-ack', clientMutationId: 'm1', ok: true });
  assert.equal(ws.sent.filter(m => m.type === 'airspace-delta').at(-1).rows[0].airspaceId, 'MOAE');
});
