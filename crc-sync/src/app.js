'use strict';

// The composition root (docs/adr/0095 §4). server.js reads the environment, makes the two real network clients, calls
// createApp(), start() and listen. createApp() wires every store, monitor and the hub, and returns the named `tickers`
// that start() runs on timers. The tests call the same function with fakes and drive the tickers by name, so nobody
// re-implements the monitor wiring.
//
// createApp only fixes the ORDER things are built in; each stage is a named builder:
//   app/http-routes.js    the HTTP routes             app/radar-picture.js  radars, coverage, surveillance
//   app/monitors.js       the monitors + efsp-alerts  app/tickers.js        every timer, by name
//   app/feed-handlers.js  the gRPC/SRS event wiring   app/archive.js        the mission reset of the flight world
//   app/airport-weather.js weather
//   app/sim-wiring.js     the SOT's sim.time and sim.mission into the clock, the mission picture and the session
//   app/sot-collections.js the SOT collections (DD1801 flight plans, airspace bookings) the plan link, routes and calendar read
//   facility/load.js      the facility directory (ADR 0177)    flight-runtime/index.js  the flight records (ADR 0176)
//   airspace/index.js     the one airspace reader (DES-AIRSPACE)
//   efsp/index.js         the kept EFSP stores: sign-on, airspaces, codes, frequencies (STATE-MODEL-PLAN-S2 Task 14)
// The old Board is not wired (docs/wip/state-model-s2/cut-list.md); an old Board file stops start-up
// (flight-runtime/old-state-guard.js). The real cycles (hub <-> producers, radar picture <-> flight runtime) are closed by
// app/late-binding.js, nowhere else.

const express     = require('express');
const http        = require('http');

const GrpcClient      = require('./grpc-client');
const SrsClient       = require('./srs-client');
const TrackStore      = require('./tracks');
const CollaborativeStore = require('./collab-store');
const AtisStore       = require('./atis-store');
const WsHub           = require('./ws-hub');
const { createEfsp }  = require('./efsp');
const { loadFacilities } = require('./facility/load');
const { createFlightRuntime } = require('./flight-runtime');
const { checkNoOldBoard } = require('./flight-runtime/old-state-guard');
const { createSot } = require('./sot');
const { createStereoRoutes } = require('./efsp/stereo-routes');
const { createAptConfig } = require('./apt-config');
const { createAtisFrequencies } = require('./atis-frequencies');
const { loadSessionConfig } = require('./session-config');
const { MissionClock, WALL_CLOCK } = require('./mission-clock');
const { MissionSession } = require('./mission-session');
const { theaterTableOf } = require('./theaters');
const { TheaterContext } = require('./theater-context');
const { createAirfieldIndex } = require('./airfields');
const { createAirspace } = require('./airspace/index.js');
const { createAirspaceService } = require('./airspace-service');
const { AirspaceCalendar } = require('./efsp/airspace-calendar');
const { ownCoalitionFrom } = require('./surveillance/iff');
const { lateBinding } = require('./app/late-binding');
const { mountAuthRoutes, mountApiRoutes } = require('./app/http-routes');
const { buildRadarPicture } = require('./app/radar-picture');
const { buildMonitors } = require('./app/monitors');
const { buildTickers } = require('./app/tickers');
const { createServerResources } = require('./server-resources');
const { createFeedHandlers } = require('./app/feed-handlers');
const { wireMissionReset } = require('./app/archive');
const { createAirportWeather } = require('./app/airport-weather');
const { createRadioRelayWire } = require('./radio/relay-wire');
const { createRelayService } = require('./radio/relay-service');
const { createSimWiring, wireMissionPicture } = require('./app/sim-wiring');
const { createSotCollections } = require('./app/sot-collections');

const FT_PER_M = 3.28084;

/**
 * @param {object} [deps]
 * @param {object} [deps.env] the environment; `LOG_LEVEL`, `CRCSYNC_TEST_RESET`, `NODE_ENV`, `CRCSYNC_MAPTILER_CLIENT_KEY` and `CRCSYNC_MAPTILER_KEY` are read here
 * @param {object} [deps.grpcClient] the DCS-gRPC client (default: a new, unconnected GrpcClient). server.js connects it
 * @param {object} [deps.srsClient] the SRS client (default: a new, unconnected SrsClient)
 * @param {object} [deps.airfields] the airfield ICAO index, src/airfields.js (default: one on the SOT's airfields answer)
 * @param {object} [deps.references] the theaters and airfields reader, src/reference-reader.js's shape (default: one on the SOT)
 * @param {Function} [deps.relayConnection] the relay's SRS connection factory (default radio/relay-srs-client.js; docs/adr/0160)
 * @param {{now:()=>number}} [deps.wallClock] the wall clock (default WALL_CLOCK, real time); tests only
 * @param {{now:()=>number, source:string}} [deps.clock] the mission clock; default a MissionClock fed by the SOT's sim.time
 *   (app/sim-wiring.js). An injected clock (a test's) is not polled
 * @param {object|null} [deps.sot] the SOT client; default createSot(env) (src/sot.js), null without CRCSYNC_SOT_URL or SOT_KEY_CRC_SYNC.
 *   Built here, not on start(): the plan link sends with it (Task 11), the followers start with it
 *
 * Test seams (a test host has no sensors and no DCS, so it names what the production wiring would add):
 * @param {object|null} [deps.missionSession] default a MissionSession on its state file, following the SOT's sim.mission; a test
 *   passes an in-memory one, which is not followed
 * @param {{beacon?:Function, callsign?:Function, gridToMagnetic?:Function}} [deps.trackSeams] how a synthetic track is
 *   read: `beacon(track)` the code it squawks (default the transponder model), `callsign(track)` its label in an alert
 *   (default the identity model), `gridToMagnetic(deg, lat, lon)` (default the theater's)
 *
 * @returns {{ http, server, wsHub, efsp, airspace, flight, monitors, tickers, serverResources, start: Function, stop: Function }}
 *   `flight` is the flight runtime (src/flight-runtime/index.js), `efsp` the kept stores (src/efsp/index.js).
 *   `http` is the express app, `server` the http.Server (never listening: server.js calls listen); `tickers` is
 *   [{ name, periodMs, tick }], installed by start() and cleared by stop().
 */
function createApp(deps = {}) {
  const env = deps.env || process.env;
  // The old model's Board file stops start-up before anything reads a file (ADR 0177; tools/split-board.js carries it over).
  checkNoOldBoard(env);
  require('./log').configure({ level: env.LOG_LEVEL }); // once per app (ADR 0097)
  const trackSeams = deps.trackSeams || {};

  const app    = express();
  /* Behind nginx (one hop): key req.ip / rate limiters on the real client from
     X-Forwarded-For, not on the nginx container's address. */
  app.set('trust proxy', 1);
  const server = http.createServer(app);
  app.use(express.json({ limit: '50kb' }));
  mountAuthRoutes(app, { env });

  // The two cycles (late-binding.js): the hub is built from the stores, the flight runtime and the monitors, whose own frames
  // leave through it; the radar picture's identity and the sign-ons read the flight runtime, built after them.
  const hubLink = lateBinding('wsHub');
  const flightLink = lateBinding('flight');
  // Controllers whose connection closed but whose sign-on grace has not run out: the hub keeps them, the PositionStores read them.
  const pendingSignOffs = new Map();

  // ── Core components ──────────────────────────────────────────────────────
  const trackStore  = new TrackStore();
  const collabStore = new CollaborativeStore({ env, persist: true, identityOf: (id) => trackStore.get(id) });
  const atisStore   = new AtisStore();
  // The SOT collections and the theaters and airfields reader (app/sot-collections.js); a new reference answer redoes the
  // mission picture, a bookings answer re-sends the calendar (both built below; called only once start() runs).
  const collections = createSotCollections({ onFlightPlans: () => flight.planLink.onPlans(collections.flightPlanAnswer()), onBookings: () => airspaceCalendar.notify(), onReference: () => missionPicture.noteReference(), references: deps.references, followers: () => [efsp.serviceFrequencies, airspace] });
  // The one airfield ICAO index (the SOT's airfields, src/airfields.js): the mission picture tags airports with it, the Boards
  // name a typed divert destination through it.
  const airfields   = deps.airfields || createAirfieldIndex({ answer: collections.references.airfields });
  const grpcClient  = deps.grpcClient || new GrpcClient({ env });
  const srsClient   = deps.srsClient || new SrsClient({ env });
  const sot = deps.sot !== undefined ? deps.sot : createSot(env);
  // The flight world (src/flight-runtime/) is durably persisted (docs/adr/0002) — deliberately NOT cleared on mission
  // reload, unlike trackStore/collabStore: flights are controller work product and survive a DCS mission reload, not just a
  // crc-sync restart. They end only at the mission reset (app/archive.js); never in the mission-reload handler.
  // The mission clock (docs/adr/0079): in-game Zulu from the SOT's sim.time (sim/sim-time-poll.js, run by start()). Every EFSP
  // time a controller reads — gates, deadlines, Strip clocks, Mutation timestamps — comes from here, never from Date.now().
  const missionClock = deps.clock || new MissionClock();
  // Wall time (docs/adr/0096): real time unless a test injects one; the plan link's window and purge read it (DES-V26 §3.2).
  const wallClock = deps.wallClock || WALL_CLOCK;
  // The map the mission is on (docs/adr/0085): transition altitude, and what "magnetic" means at a position on the mission date.
  // The one place a typed magnetic value becomes true, and the source of the `theater` message.
  const theaterContext = new TheaterContext({ theaters: theaterTableOf(collections.references.theaters), answer: collections.references.theaters, clock: missionClock });
  // F3 mission session (docs/adr/0086, 0108): which mission we are in, as the SOT's sim.mission says (app/sim-wiring.js). Built
  // before the EFSP because the airspace registry is scoped to the mission's theater (docs/adr/0098 §2); its reset ends the
  // flight world's session (S6).
  const missionSession = deps.missionSession || new MissionSession({ env });
  // Configuration that used to be read when a module was required is read here, once, from `env` (ADR 0095 §4).
  // The facility directory (ADR 0177): every efsp-facility-*.json, strict (an old-format file stops start-up).
  const { directory } = loadFacilities({ env });
  const stereoRoutes = createStereoRoutes({ env });
  const aptConfig = createAptConfig({ env });
  const ownCoalition = ownCoalitionFrom(env);
  const sessionConfig = loadSessionConfig();
  // The kept EFSP stores; a sign-on or sign-off runs the flight store's H189 revert under the H190 grace (P5).
  const efsp = createEfsp({
    directory, env, clock: missionClock, wallClock,
    currentTheater: () => theaterContext.theatre || null,
    isAbsent: (controllerId) => pendingSignOffs.has(controllerId),
    onStaffingChanged: () => flightLink.get().store.staffingChanged(),
    // docs/adr/0171: a frequencies answer's deltas and the Positions whose frequencies it changed.
    onFrequencyFrames: (frames) => hubLink.get().deliverEfsp(frames),
  });
  const facilityConfig = efsp.facility;

  // The airports' ATIS frequencies are SOT records (docs/wip/DES-SSOT-P05-FREQ.md §5.4): an answer that changes them sends the
  // apt-config message again.
  const atisFrequencies = createAtisFrequencies({ serviceFrequencies: efsp.serviceFrequencies, onChange: () => hubLink.get().broadcastAptConfig() });

  // ── The radar picture (docs/adr/0042) and what a controller is told about a contact (docs/adr/0059) ───────────────
  const radarPicture = buildRadarPicture({ env, hubLink, flightLink, trackStore, efsp, facilityConfig, ownCoalition, collabStore, srsClient, grpcClient, theaterContext });
  const { picture, surveillance } = radarPicture;

  // ── Airspace (docs/wip/DES-AIRSPACE.md): definitions and bookings from the SOT, one reader for everyone who asks ──
  const airspace = createAirspace({
    directory, theater: () => theaterContext.theatre || null, wallClock, log: require('./log').logger('airspace'),
    groundFt: (lat, lon) => { const m = radarPicture.terrainStore.elevationAt(lon, lat); return m === null ? null : m * FT_PER_M; },
  });

  // ── The flight records (ADR 0176, STATE-MODEL-PLAN-S2 Tasks 8-13) ─────────────────────────────────────────────
  const flight = createFlightRuntime({
    env, directory, kept: efsp, airspaces: airspace.areas, trackStore, transponders: surveillance.transponders,
    convergenceAt: (lat, lon) => theaterContext.convergenceAt(lat, lon),
    missionData: () => hubLink.get().getMissionData(),
    clock: missionClock, wallClock, signOnGraceMs: sessionConfig.signOnGraceMs, sot, log: require('./log').logger('flight'),
  });
  flightLink.bind(flight);
  // The code allocator is the kept stores' file (Q35): every flight change may have taken or released a code.
  flight.store.onChange(() => efsp.persist());
  flight.store.onReset(() => efsp.persist());
  flight.wire.onFrames((frame) => hubLink.get().deliverEfsp([frame]));
  wireMissionReset({ missionSession, store: flight.store, planLink: flight.planLink });

  // ── What the process itself costs (docs/adr/0141): CPU, memory, event-loop delay, each ticker's run time ─────────────
  const serverResources = createServerResources({
    counts: () => ({ sessions: hubLink.get().sessionCount(), tracks: trackStore.getAll().length }),
  });
  // Per-airport weather (GET /api/apt-weather).
  const airportWeather = createAirportWeather({ grpcClient });

  // ── The monitors, and the one place efsp-alerts is composed ────────────────────────────────────────
  const monitors = buildMonitors({
    efsp, airspaces: airspace.areas, flight: flight.adapters, missionClock, trackStore, surveillance, theaterContext, grpcClient, hubLink, trackSeams,
    terrainStore: radarPicture.terrainStore,
  });

  // ── The linked-frequency relay (docs/adr/0160): crc-sync's own SRS client(s), connected only while a network exists ──
  const relayService = createRelayService({
    endpoint: SrsClient.endpointOf(env), ownCoalition,
    deliver: (out) => hubLink.get().sendRadioRelay(out),
    createConnection: deps.relayConnection,
  });

  // ── The hub ────────────────────────────────────────────────────────────────
  const wsHub = new WsHub({
    trackStore, collabStore, efsp, flightWire: flight.wire, picture, surveillance, clock: missionClock, theater: theaterContext, downloadUrl: env.CRCSYNC_DOWNLOAD_URL || null,
    wallClock, signOnGraceMs: sessionConfig.signOnGraceMs, aptConfig, atisFrequencies, pendingSignOffs,
    timeTick: serverResources.time,
    conflictAlert: monitors.conflictAlertMonitor, // docs/adr/0145: a controller's suppress of one alert
    radioRelay: createRadioRelayWire({ service: relayService }), // docs/adr/0160: the link groups the relay works from
  });
  hubLink.bind(wsHub);

  // ── Weather ────────────────────────────────────────────────────────────────
  const missionState = { lastMissionData: null }; // the last mission loaded (app/feed-handlers.js writes it)
  // The mission load joined with the SOT's theater; ready, it re-derives all that belonged to the theater (the booking
  // calendar, built below, included).
  const missionPicture = wireMissionPicture({ references: collections.references, airfields, wsHub, theaterContext, facilityConfig, currentRadars: radarPicture.currentRadars, terrainStore: radarPicture.terrainStore, airportWeather, onTheater: () => airspaceCalendar.notify() });

  // ── HTTP: the on-demand RPC proxy endpoints (per-action, not shared streams) ─────────────────────────
  mountApiRoutes(app, { flightPlans: collections.flightPlans, missionClock, wallClock, atisStore, atisFrequencies, grpcClient, wsHub, stereoRoutes, theaterContext, airportWeather, terrainStore: radarPicture.terrainStore, serverResources });

  // Test-only (Playwright harness); mounts nothing unless CRCSYNC_TEST_RESET=1, see src/test-reset.js.
  // Required only here: test-reset.js mints its boot id (crypto.randomUUID) when loaded.
  if (env.CRCSYNC_TEST_RESET === '1') require('./test-reset').mountTestReset(app, { env, hooks: { setWireProtocol: (n) => wsHub.setWireProtocolForTest(n) } });

  // ── The airspace registry's server-to-server API, for sourcedcs-web (docs/adr/0098 §9). No token: every route 503. ──
  app.use('/api/airspace-registry', createAirspaceService({
    efsp, getToken: () => env.AIRSPACE_SERVICE_TOKEN, broadcast: (frames) => wsHub.deliverEfsp(frames),
  }));

  // ── The booking calendar, information only: the SOT's airspace bookings (app/sot-collections.js), sent to every
  // session on each answer and each theater change, and re-checked on a ticker so ended bookings drop (docs/adr/0098 §9,
  // DES-SSOT-P04 §5.3). ──
  const airspaceCalendar = new AirspaceCalendar({
    bookings: collections.bookings,
    currentTheater: () => efsp.airspaceStore.currentTheater(),
    bookingUrl: env.CRCSYNC_SOURCEDCS_WEB_PUBLIC_URL ? `${String(env.CRCSYNC_SOURCEDCS_WEB_PUBLIC_URL).replace(/\/+$/, '')}/bookings.html` : null,
    onChange: (msg) => wsHub.broadcastAirspaceCalendar(msg),
  });

  // ── Tickers (app/tickers.js) and the feed's event handlers (app/feed-handlers.js) ─────────────────────
  // Every ticker is timed (server-resources.js); the tests drive these same ticks by name.
  const tickers = buildTickers({
    wsHub, trackStore, collabStore, atisStore, surveillance, theaterContext, missionClock, wallClock, picture: radarPicture, monitors,
    airportWeather, airspaceCalendar, flightTickers: flight.tickers, missionState, clockPolled: () => sim.polling(),
  }).map(serverResources.timed);
  const feed = createFeedHandlers({
    grpcClient, srsClient, trackStore, surveillance, missionSession, wsHub,
    coverageEngine: radarPicture.coverageEngine, collabStore, missionState, missionPicture,
  });

  const sim = createSimWiring({ env, sot, pollClock: !deps.clock, followSession: !deps.missionSession, missionClock, missionPicture, missionSession, wsHub, theaterContext, collections });
  const timers = [];
  let started = false;

  function start() {
    if (started) return;
    started = true;
    wsHub.attach(server);
    feed.attach();
    for (const t of tickers) timers.push(setInterval(() => t.tick(), t.periodMs));
    sim.start();
    serverResources.start();
    airspaceCalendar.notify(); // the first message does not wait for the first answer: until then, UNAVAILABLE
  }

  function stop() {
    if (!started) return;
    started = false;
    for (const h of timers.splice(0)) clearInterval(h);
    sim.stop();
    serverResources.stop();
    feed.detach();
    wsHub.stop();
    relayService.stop();
  }

  return {
    http: app, server, wsHub, efsp, airspace, flight, tickers, serverResources, relayService, start, stop,
    monitors: { conflictAlert: monitors.conflictAlertMonitor },
    // The stores and models the tests read and drive directly.
    trackStore, collabStore, atisStore, airspaceCalendar, surveillance, theaterContext, missionClock, missionSession, grpcClient, srsClient,
    broadcastEfspAlerts: monitors.broadcastEfspAlerts,
  };
}

module.exports = { createApp };
