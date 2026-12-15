'use strict';

// The wire surface (docs/adr/0103): what a client and the server must agree on, computed from the code. Shared by
// tests/wire-protocol.test.mjs (compares it with tests/fixtures/wire-surface.json) and tools/wire-record.js (records it).
// Scans source text for message types, reads the server's own type, op-kind and key lists (never a copy of them), and
// builds frames from a real hub, a real flight wire and the frame builders for their keys. Well under a second.
//
// What it covers: message types (the hub's, the kept EFSP families', sign-on and resync, the radio relay's, the flight
// wire's); each kept store family's op kinds, keyed by its message type; the SFA pool's frequency uses; each synced
// store's sync keys; the top-level keys of the hub frames, of every store delta and of the flight wire's frames
// (src/flight-runtime/wire/, STATE-MODEL-PLAN-S2 Task 15). Not covered (docs/wip/WIRE-RECORD.md): the keys inside a
// flight record, a relation, a request, a place, a section or another store's record, ack payloads, and the EFSP
// snapshot's fixed keys.

const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', 'src');
const EFSP = path.join(SRC, 'efsp');
const FLIGHT_WIRE = path.join(SRC, 'flight-runtime', 'wire');

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith('.js') ? [path.join(dir, e.name)] : []);
}
const read = (f) => fs.readFileSync(f, 'utf8');
const uniq = (a) => [...new Set(a)].sort();
const grab = (text, re) => [...text.matchAll(re)].map(m => m[1]);
const keys = (m) => Object.keys(m).sort();
function fnBody(text, head, end = '\n  }\n') {
  const start = text.indexOf(head);
  if (start < 0) throw new Error(`wire-surface: ${head} not found; update tools/wire-surface.js`);
  return text.slice(start, text.indexOf(end, start));
}

function messageTypes() {
  const hub = read(path.join(SRC, 'ws-hub.js'));
  const keptWire = read(path.join(EFSP, 'kept-wire.js'));
  const families = require(path.join(EFSP, 'wire', 'families'));
  const flightMessages = require(path.join(FLIGHT_WIRE, 'messages.js'));
  const flightFrames = require(path.join(FLIGHT_WIRE, 'frames.js'));
  const dispatch = fnBody(keptWire, 'function handleMessage(', '\n}\n');
  const onMessage = fnBody(hub, '  _onMessage(ws, session, raw) {');

  const clientToServer = uniq([
    ...grab(dispatch, /msg\.type === '(efsp-[a-z-]+)'/g),
    ...families.FAMILIES.map(f => f.type),
    ...grab(onMessage, /case '([A-Za-z-]+)'/g),
    ...grab(onMessage, /msg\.type === '([A-Za-z-]+)'/g),
    ...flightMessages.MESSAGE_TYPES,
  ]);

  const outbound = new Set(grab(hub, /version:\s*VERSION,\s*type:\s*'([A-Za-z-]+)'/g));
  const efspFiles = [...fs.readdirSync(EFSP).filter(f => f.endsWith('.js')).map(f => path.join(EFSP, f)),
    ...walk(path.join(EFSP, 'wire'))];
  for (const f of [...efspFiles, path.join(SRC, 'ws-hub.js')]) for (const t of grab(read(f), /type: '(efsp-[a-z-]+)'/g)) outbound.add(t);
  for (const f of families.FAMILIES) { outbound.delete(f.type); for (const t of [f.ackType, f.deltaType]) if (t) outbound.add(t); }
  for (const t of flightFrames.FRAME_TYPES) outbound.add(t);
  // The radio relay family (docs/adr/0160): its own file under src/radio/, its frames in wire/kept-frames.js.
  const relayWire = read(path.join(SRC, 'radio', 'relay-wire.js'));
  const relayIn = grab(relayWire, /const [A-Z_]+ = '(radio-[a-z-]+)'/g);
  if (!relayIn.length) throw new Error('wire-surface: no radio- message type in src/radio/relay-wire.js; update tools/wire-surface.js');
  for (const f of efspFiles) for (const t of grab(read(f), /type: '(radio-[a-z-]+)'/g)) outbound.add(t);
  return { clientToServer: uniq([...clientToServer, ...relayIn]), serverToClient: uniq([...outbound]) };
}

/** A stub of a synced store: what a delta builder reads off it. */
const stubStore = (extra = {}) => ({ currentSeq: 1, epoch: 'e', ...extra });

/** An empty flight world, its store as the flight wire reads it (index.js), and a real flight wire over it. */
function flightWireOnEmptyWorld() {
  const { createFlightWire } = require(path.join(FLIGHT_WIRE, 'index.js'));
  const world = { flights: {}, relations: {}, requests: {}, places: {} };
  const store = { seq: 1, epoch: 'e', missionId: 'm', world: () => world, views: () => ({}), items: () => [], onChange() {}, onReset() {} };
  const directory = { facilityOf: () => null, fieldsOfFacility: () => [], sectionsOf: () => [] };
  const planLink = { filedOf: () => null, planNoteOf: () => null, adopt: (x) => x.create };
  const wire = createFlightWire({
    store, directory, planLink, staffing: { hatsOf: () => [] }, codes: { allocate() {}, release() {} },
    lookupsFor: () => ({}), clock: { now: () => 0 }, wallClock: { now: () => 0 }, feed: { bindByHand: () => true },
  });
  const { sessionView } = require(path.join(FLIGHT_WIRE, 'session-view.js'));
  const view = sessionView({ world, hats: [], marks: {}, directory, planLink, now: 0, lookups: {} });
  return { wire, view };
}

/** The flight wire's frames (frames.js): an ack (refused and ok with an item, merged), a snapshot, the
 *  suggestions, a delta. */
function flightFrameKeys(flight) {
  const frames = require(path.join(FLIGHT_WIRE, 'frames.js'));
  const { deltaBody } = require(path.join(FLIGHT_WIRE, 'view-diff.js'));
  const refused = frames.ackFrame('c', { ok: false, refusal: { refusal: 'X' } });
  const okWithItem = frames.ackFrame('c', { ok: true, itemId: 'i' });
  return {
    'flight-ack': uniq([...Object.keys(refused), ...Object.keys(okWithItem)]),
    'flight-snapshot': keys(flight.wire.snapshotFor({ controllerId: 'wire-surface' })),
    'flight-suggestions': keys(frames.suggestionsFrame({ clientMutationId: 'c', hat: 'h', subjectId: 's' }, 1, [])),
    'flight-delta': keys(frames.deltaFrame({ seq: 1, epoch: 'e' }, deltaBody(flight.view, flight.view, []))),
  };
}

function frameKeys() {
  const WsHub = require(path.join(SRC, 'ws-hub.js'));
  const TrackStore = require(path.join(SRC, 'tracks.js'));
  const Collab = require(path.join(SRC, 'collab-store.js'));
  const frames = require(path.join(EFSP, 'wire', 'kept-frames.js'));
  const airspaceFamily = require(path.join(EFSP, 'wire', 'families', 'airspace.js'));
  const flight = flightWireOnEmptyWorld();
  const hub = new WsHub({
    trackStore: new TrackStore(), collabStore: new Collab(), flightWire: flight.wire,
    efsp: { heartbeatStores: () => ({}) },
  });
  hub._weather = { pressurePa: 101325, tempK: 288 };
  hub._missionId = 'm';
  hub._missionData = { bullseye: null, airports: [], waypoints: [], drawings: [], theatre: 'T' };
  const airspaceStore = stubStore({ currentTheater: () => 'T' });
  const airspaceDelta = airspaceFamily.broadcasts({ theater: 'T', airspace: {} }, { airspaceStore }).primary;
  const { AirspaceCalendar } = require(path.join(EFSP, 'airspace-calendar.js'));
  const calendar = new AirspaceCalendar({ bookings: () => null, currentTheater: () => 'T', bookingUrl: 'x' });
  return {
    'status': keys(hub._statusMsg()),
    'weather': keys(hub._weatherMsg()),
    'game-time': keys(hub._gameTimeMsg()),
    'atis': keys(hub._atisMsg()),
    'apt-config': keys(hub._aptConfigMsg()),
    'init': keys(hub._initMsg()),
    'update-required': keys(new WsHub({ trackStore: new TrackStore(), collabStore: new Collab(), downloadUrl: 'x' })._updateRequiredMsg(1)),
    // The alert state (docs/adr/0119 added `airspaceEntry`): its slices are its top-level keys.
    'efsp-alerts': keys(hub._efspAlertsMsg(null)),
    // The heartbeat: the kept stores' sequences and the flight world's (Task 14).
    'efsp-heartbeat': keys(hub._heartbeat()),
    // Every store delta, from the builder the server sends it with (kept-frames.js; the airspace delta is built in its family).
    'efsp-airspace-delta': keys(airspaceDelta),
    'efsp-frequency-delta': keys(frames.frequencyDelta({ state: () => 'OK', rowsFor: () => [] }, 'F')),
    'efsp-positions': keys(frames.positionsFrame('F', [])),
    // The booking calendar (docs/wip/DES-SSOT-P04.md §5.3), with its optional booking link.
    'efsp-airspace-calendar': keys(calendar.message()),
    ...flightFrameKeys(flight),
  };
}

// The `op.kind` each kept store family accepts, keyed by the family's message type, each from the list its store or family exports.
function storeOpKinds() {
  const { AIRSPACE_OP_KINDS } = require(path.join(EFSP, 'airspace-store.js'));
  return {
    'efsp-airspace-mutation': uniq(AIRSPACE_OP_KINDS),
    'efsp-frequency-mutation': uniq(require(path.join(EFSP, 'wire', 'families', 'frequency.js')).opKinds), // docs/adr/0131, 0171
  };
}

// Each synced store's declaration (stores.js, docs/adr/0106): its snapshot/heartbeat key, seq and epoch keys and delta type.
function storeSync() {
  const { STORE_SYNC } = require(path.join(EFSP, 'stores.js'));
  return STORE_SYNC.map(({ key, seqKey, epochKey, deltaType }) => ({ key, seqKey, epochKey, deltaType }))
    .sort((a, b) => a.key.localeCompare(b.key));
}

function computeSurface() {
  const { clientToServer, serverToClient } = messageTypes();
  const { SFA_USE } = require(path.join(EFSP, 'sfa.js'));
  return {
    clientToServer, serverToClient,
    storeOpKinds: storeOpKinds(),
    // docs/adr/0117: the SFA pool's frequency uses (a frequency row's `use`).
    sfaUses: keys(SFA_USE),
    storeSync: storeSync(),
    frameKeys: frameKeys(),
  };
}

module.exports = { computeSurface };
