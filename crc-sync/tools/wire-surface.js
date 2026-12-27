'use strict';

// The wire surface (docs/adr/0103): what a client and the server must agree on, computed from the code. Shared by
// tests/wire-protocol.test.mjs (compares it with tests/fixtures/wire-surface.json) and tools/wire-record.js (records it).
// Scans source text for message types, reads the server's own type, op-kind and key lists (never a copy of them), and
// builds frames from a real hub, a real flight wire and the frame builders for their keys. Well under a second.
//
// What it covers: message types (the hub's, the kept EFSP answer wires', sign-on and resync, the radio relay's, the flight
// wire's, the airspaces'); each kept answer wire's op kinds, keyed by its message type; the SFA pool's frequency uses; the
// top-level keys of the hub frames, of every store delta and of the flight wire's frames
// (src/flight-runtime/wire/, STATE-MODEL-PLAN-S2 Task 15), of the airspace frames with their areas and rows, and of the
// PAR picture with its approaches and flights (src/par/wire.js, docs/adr/0190), and of the published points
// (src/points/points-frame.js, docs/adr/0193). Not covered (docs/wip/WIRE-RECORD.md): the keys inside a
// flight record, a relation, a request, a place, a section or another store's record, ack payloads, and the EFSP
// snapshot's fixed keys.

const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', 'src');
const EFSP = path.join(SRC, 'efsp');
const FREQUENCIES = path.join(SRC, 'frequencies');
const PLANS = path.join(SRC, 'flight-runtime', 'plans');
const FLIGHT_WIRE = path.join(SRC, 'flight-runtime', 'wire');
const AIRSPACE = path.join(SRC, 'airspace');
const PAR = path.join(SRC, 'par');
const POINTS = path.join(SRC, 'points');
const SHIPS = path.join(SRC, 'flight-runtime', 'ships');
const SHIP_PICTURE = path.join(SHIPS, 'picture-wire.js');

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
  const keptWire = read(path.join(EFSP, 'wire.js'));
  const answerWires = [require(path.join(FREQUENCIES, 'frequency-wire.js')), require(path.join(PLANS, 'plan-file-wire.js'))];
  const askWire = require(path.join(SRC, 'positions', 'position-ask-wire.js'));
  const flightMessages = require(path.join(FLIGHT_WIRE, 'messages.js'));
  const flightFrames = require(path.join(FLIGHT_WIRE, 'frames.js'));
  const airspaceMessages = require(path.join(AIRSPACE, 'messages.js'));
  const dispatch = fnBody(keptWire, 'function handleMessage(', '\n}\n');
  const onMessage = fnBody(hub, '  _onMessage(ws, session, raw) {');

  const clientToServer = uniq([
    ...grab(dispatch, /msg\.type === '(efsp-[a-z-]+)'/g),
    ...answerWires.map(w => w.MESSAGE), ...Object.values(askWire.MESSAGES),
    ...grab(onMessage, /case '([A-Za-z-]+)'/g),
    ...grab(onMessage, /msg\.type === '([A-Za-z-]+)'/g),
    ...flightMessages.MESSAGE_TYPES, airspaceMessages.CHANGE,
  ]);

  const outbound = new Set(grab(hub, /version:\s*VERSION,\s*type:\s*'([A-Za-z-]+)'/g));
  // Every server file: a frame type is found wherever it is built.
  const serverFiles = walk(SRC);
  for (const f of serverFiles) {
    for (const t of grab(read(f), /type: '(efsp-[a-z-]+)'/g)) outbound.add(t);
    // An answer built by src/wire/answer.js names its type as answerFrame's first argument.
    for (const t of grab(read(f), /answerFrame\('((?:efsp|radio)-[a-z-]+)'/g)) outbound.add(t);
  }
  for (const w of answerWires) { outbound.delete(w.MESSAGE); outbound.add(w.ACK); }
  for (const t of Object.values(askWire.MESSAGES)) outbound.delete(t);
  for (const t of askWire.ACKS) outbound.add(t);
  const parWire = require(path.join(PAR, 'wire.js'));
  const pointsFrames = require(path.join(POINTS, 'points-frame.js'));
  for (const t of [...flightFrames.FRAME_TYPES, ...airspaceMessages.FRAME_TYPES, ...parWire.FRAME_TYPES, ...require(SHIP_PICTURE).FRAME_TYPES, ...pointsFrames.FRAME_TYPES]) outbound.add(t);
  // The radio relay family (docs/adr/0160): its own file under src/radio/, its frames in efsp/frames.js.
  const relayWire = read(path.join(SRC, 'radio', 'relay-wire.js'));
  const relayIn = grab(relayWire, /const [A-Z_]+ = '(radio-[a-z-]+)'/g);
  if (!relayIn.length) throw new Error('wire-surface: no radio- message type in src/radio/relay-wire.js; update tools/wire-surface.js');
  for (const f of serverFiles) for (const t of grab(read(f), /type: '(radio-[a-z-]+)'/g)) outbound.add(t);
  return { clientToServer: uniq([...clientToServer, ...relayIn]), serverToClient: uniq([...outbound]) };
}

/** An empty flight world, its store as the flight wire reads it (index.js), and a real flight wire over it. */
function flightWireOnEmptyWorld() {
  const { createFlightWire } = require(path.join(FLIGHT_WIRE, 'index.js'));
  const world = { flights: {}, relations: {}, requests: {}, places: {} };
  const store = { seq: 1, epoch: 'e', missionId: 'm', world: () => world, views: () => ({}), items: () => [], onChange() {}, onReset() {} };
  const directory = { facilityOf: () => null, fieldsOfFacility: () => [], sectionsOf: () => [], shipIds: () => [] };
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

/** What every session sees of one area, one route and one hot booking (src/airspace/view.js). */
function airspaceView() {
  const { viewFor } = require(path.join(AIRSPACE, 'view.js'));
  const area = { airspaceId: 'A', kind: 'AREA', type: 'MOA', floor: null, ceiling: null };
  const route = { airspaceId: 'R', kind: 'ROUTE', type: 'IR', legs: [{}] };
  const booking = { id: 'b', startMs: 0, endMs: 1, floor: null, ceiling: null, callsigns: ['C'] };
  const view = viewFor([], { world: { flights: {}, relations: {} }, pointOf: () => null, times: { realNow: 0, hhmm: () => '0000' },
    areas: { state: () => 'OK', all: () => [area, route], running: () => [booking], coming: () => [] } });
  return view;
}

/** The airspace frames (src/airspace/messages.js). */
function airspaceFrameKeys() {
  const frames = require(path.join(AIRSPACE, 'messages.js'));
  const view = airspaceView();
  return {
    'airspace-ack': uniq([...keys(frames.ackFrame('c', { ok: true })), ...keys(frames.ackFrame('c', { ok: false, refusal: { refusal: 'X' } }))]),
    'airspace-snapshot': keys(frames.snapshotFrame(view)),
    'airspace-delta': keys(frames.deltaFrame(view)),
  };
}

/** The keys of an area, a row and a callsign in them. */
function airspaceKeys() {
  const { areas, rows } = airspaceView();
  return { area: uniq(areas.flatMap(Object.keys)), row: keys(rows[0]), callsign: keys(rows[0].callsigns[0]) };
}

/** The PAR picture: the frame, an approach and a worked flight (src/par/wire.js's key lists, which approachFor builds). */
function parKeys() {
  const w = require(path.join(PAR, 'wire.js'));
  return { frame: keys(w.pictureFrame(0, [])), approach: uniq(w.APPROACH_KEYS), flight: uniq(w.FLIGHT_KEYS) };
}

/** The ship picture: the frame and a ship in it (picture.js), one that is not seen: every key is there. */
function shipPictureKeys() {
  const { createShipPicture } = require(path.join(SHIPS, 'picture.js'));
  const none = () => null;
  const ship = createShipPicture({ ships: { positionOf: none, motionOf: none, observationOf: none, escortsOf: () => [] }, store: { world: () => ({ shipAircraft: {}, places: { S: { facts: { flyingCase: { state: 'CASE_1', values: {} }, landingArea: { values: { minWindKt: null } }, shipOrder: { values: { guard: null } } } } } }) },
    directory: { deckOf: () => ({ landingAreaDeg: 0 }), shipAreaOf: none }, lookupsFor: () => ({ deckPlanOf: none, catapultsOf: () => [] }), toMagnetic: none, windNow: none, orderedNow: none, windowsNow: () => ({}), layoutNow: () => ({ axisDeg: null, stations: {} }), cameBackTo: () => [], fieldAt: () => null, clock: { now: () => 0 } }).pictureOf('S');
  return { frame: keys(require(SHIP_PICTURE).pictureFrame(0, [])), ship: keys(ship) };
}

/** The published points: the frame and a point in it (src/points/points-frame.js). */
function publishedPointsKeys() {
  const { pointsFrame } = require(path.join(POINTS, 'points-frame.js'));
  const frame = pointsFrame({ published: new Map([['A', { lat: 0, lon: 0, boundary: false }]]) });
  return { frame: keys(frame), point: keys(frame.points[0]) };
}

function frameKeys() {
  const WsHub = require(path.join(SRC, 'ws-hub.js'));
  const TrackStore = require(path.join(SRC, 'tracks.js'));
  const Collab = require(path.join(SRC, 'collab-store.js'));
  const frames = require(path.join(EFSP, 'frames.js'));
  const flight = flightWireOnEmptyWorld();
  const hub = new WsHub({
    trackStore: new TrackStore(), collabStore: new Collab(), flightWire: flight.wire,
  });
  hub._weather = { pressurePa: 101325, tempK: 288 };
  hub._missionId = 'm';
  hub._missionData = { bullseye: null, airports: [], waypoints: [], drawings: [], theatre: 'T' };
  return {
    'status': keys(hub._statusMsg()),
    'weather': keys(hub._weatherMsg()),
    'game-time': keys(hub._gameTimeMsg()),
    'airport-state': keys(hub._airportStateMsg()),
    'init': keys(hub._initMsg()),
    'update-required': keys(new WsHub({ trackStore: new TrackStore(), collabStore: new Collab(), downloadUrl: 'x' })._updateRequiredMsg(1)),
    // The alert state (docs/adr/0119 added `airspaceEntry`): its slices are its top-level keys.
    'efsp-alerts': keys(hub._efspAlertsMsg(null)),
    // The heartbeat: the flight world's sequence.
    'efsp-heartbeat': keys(hub._heartbeat()),
    // Every store delta, from the builder the server sends it with (efsp/frames.js).
    'efsp-frequency-delta': keys(frames.frequencyDelta({ state: () => 'OK', rowsFor: () => [] }, 'F')),
    'efsp-positions': keys(frames.positionsFrame('F', [])),
    ...airspaceFrameKeys(),
    ...flightFrameKeys(flight),
  };
}

// The `op.kind` each kept answer wire accepts, keyed by its message type, each from the list its wire exports.
function storeOpKinds() {
  return {
    'airspace-change': uniq(require(path.join(AIRSPACE, 'messages.js')).CHANGE_KINDS),
    'efsp-frequency-mutation': uniq(require(path.join(FREQUENCIES, 'frequency-wire.js')).OP_KINDS), // docs/adr/0131, 0171
  };
}

function computeSurface() {
  const { clientToServer, serverToClient } = messageTypes();
  const { SFA_USE } = require(path.join(FREQUENCIES, 'sfa.js'));
  return {
    clientToServer, serverToClient,
    storeOpKinds: storeOpKinds(),
    // docs/adr/0117: the SFA pool's frequency uses (a frequency row's `use`).
    sfaUses: keys(SFA_USE),
    frameKeys: frameKeys(),
    airspace: airspaceKeys(),
    par: parKeys(),
    shipPicture: shipPictureKeys(),
    publishedPoints: publishedPointsKeys(),
  };
}

module.exports = { computeSurface };
