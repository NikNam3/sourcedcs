'use strict';

/* A DCS-gRPC stand-in that is just enough for the SOT and crc-sync to load a mission: GetTheatre, one airdrome, and what the
 * SOT's DCS link asks for (sot/src/sim/dcs-link.ts; the handler shapes are sot/tests/helpers/fake-dcs.ts's):
 * TimerService's GetTimeZero and GetTime (the wall clock by default, as crc-sync showed before the SOT), StreamEvents (open and silent, no
 * mission_start) and CustomService.Eval for the SOT's fingerprint Lua only (the mission's sortie, date and start time).
 * Every other RPC, and an Eval of any other Lua, is left unimplemented, which crc-sync already treats as "not available"
 * (navpoints, drawings and bullseye resolve empty, the unit stream retries). The harness points crc-sync's DCS_GRPC_HOST and
 * the SOT's SOT_DCS_GRPC_HOST at `fakeDcsPort(syncPort)`, where nothing listens until a spec calls `startFakeDcs`; that is the
 * same hermetic "no DCS" as before for every other spec (the SOT answers NO_DCS).
 *
 * Why it exists: the airspaces, the transition altitude and the airfields are those of the loaded mission's theater; a spec
 * that needs one of them needs a theater.
 */

const path = require('path');
const { createRequire } = require('module');

const SYNC_DIR = path.join(__dirname, '..', '..', '..', 'crc-sync');
const syncRequire = createRequire(path.join(SYNC_DIR, 'package.json'));

/** Where the harness's crc-sync looks for DCS-gRPC: next to its own port, so every lane has its own. */
const fakeDcsPort = (syncPort) => syncPort + 200;

// What the SOT's load Eval asks for (sot/src/sim/load-lua.ts's LOAD_LUA: the fingerprint fields and the weather). Any
// other Lua is crc-sync's.
const isFingerprintLua = (lua) => /^return net\.lua2json\(\{ sortie = env\.mission\.sortie,/.test(String(lua));
// crc-sync's nav point query (grpc-client.js _getNavpoints), the blue coalition's; asked only of a fake with `navPoints`.
const isBlueNavPointLua = (lua) => /env\.mission\.coalition\.blue\.nav_points/.test(String(lua));
// The Lua crc-sync's traffic sends (crc-sync/src/traffic/dcs-lua.js) is flown by its own tests' fake, with `aircraft: true`.
const TRAFFIC_FAKE = path.join(SYNC_DIR, 'tests', 'helpers', 'fake-dcs-aircraft.js');
const SHIPS_FAKE = path.join(SYNC_DIR, 'tests', 'helpers', 'fake-dcs-ships.js');
const DECK_FAKE = path.join(SYNC_DIR, 'tests', 'helpers', 'fake-dcs-deck.js');
const STEP_S = 1;
const MS_PER_KT = 0.514444;
const DECK_LEVEL_M = 0;
const FIRST_SHIP_ID = 700;
const FIELDS = { sortie: 'E2E', date: { Year: 2016, Month: 6, Day: 21 }, start_time: 0 };

/**
 * `units: true` also serves MissionService.StreamUnits (crc-sync docs/adr/0122's e2e: an aircraft crossing an airspace
 * boundary): `setUnit({id, lat, lon, altM, ...})` sends a unit to every open stream and to every stream opened later. Off by
 * default, so every other spec keeps the "no units" rig. `time` is a fixed scenario datetime (ISO); unset, each answer is
 * the wall clock. `navPoints` ([{name, lat, lon}]) are the mission's fixes; none by default. A unit's `player` is the name
 * SRS knows its pilot by; without one it is an AI aircraft. `weather` is the mission's `env.mission.weather` (as
 * sot/tests/helpers/mission-weather.ts's RAW); unset, the load has none and the SOT's sim.weather answers NONE.
 * `ships: true` (with the units) sails the ships given to `ships.add(name, type, place)`, once a second, by the ways crc-sync orders.
 * `aircraft: true` (with the units) lets crc-sync's traffic make, steer and remove aircraft, and flies them once a second.
 */
async function startFakeDcs(port, { theatre = 'Syria', units = false, time = null, navPoints = null, weather = null, aircraft = false, ships = false } = {}) {
  const traffic = aircraft ? require(TRAFFIC_FAKE).createFakeAircraft() : null;
  const sea = ships ? require(SHIPS_FAKE).createFakeShips() : null, deck = ships ? require(DECK_FAKE).createFakeDeck() : null;
  const shipTypes = new Map(); // unit name -> { id, type }
  const grpc = syncRequire('@grpc/grpc-js');
  const protoLoader = syncRequire('@grpc/proto-loader');
  const root = process.env.DCS_GRPC_PROTO_PATH || path.join(SYNC_DIR, '..', 'dcs-grpc-protos');
  const server = new grpc.Server();
  const live = new Map(); // unit id -> the StreamUnitsResponse last sent for it
  const streams = new Set(); // open StreamUnits calls
  const events = new Set(); // open StreamEvents calls: never written to, ended on stop
  const track = (set, call) => {
    set.add(call);
    const drop = () => set.delete(call);
    call.on('cancelled', drop);
    call.on('close', drop);
    call.on('error', drop);
  };
  const load = (file, ...names) => {
    const def = protoLoader.loadSync(path.join(root, file), { keepCase: true, includeDirs: [root] });
    return names.reduce((node, n) => node[n], grpc.loadPackageDefinition(def));
  };
  const world = load('dcs/world/v0/world.proto', 'dcs', 'world', 'v0', 'WorldService');
  const mission = load('dcs/mission/v0/mission.proto', 'dcs', 'mission', 'v0', 'MissionService');
  const timer = load('dcs/timer/v0/timer.proto', 'dcs', 'timer', 'v0', 'TimerService');
  const custom = load('dcs/custom/v0/custom.proto', 'dcs', 'custom', 'v0', 'CustomService');
  server.addService(mission.service, {
    StreamEvents: (call) => track(events, call),
    ...(units || traffic || sea ? {
      StreamUnits: (call) => {
        track(streams, call);
        for (const msg of live.values()) call.write(msg);
      },
    } : {}),
  });
  const now = () => new Date(time || Date.now());
  server.addService(timer.service, {
    GetTimeZero: (_call, cb) => cb(null, { time: 0, day: now().getUTCDate(), month: now().getUTCMonth() + 1, year: now().getUTCFullYear() }),
    GetTime: (_call, cb) => cb(null, { time: (now().getTime() % 86400000) / 1000 }),
  });
  server.addService(custom.service, {
    // Double-encoded, as DCS-gRPC answers net.lua2json.
    Eval: (call, cb) => {
      const answer = isFingerprintLua(call.request.lua) ? { ...FIELDS, ...(weather ? { weather } : {}) }
        : navPoints && isBlueNavPointLua(call.request.lua) ? navPoints.map(p => ({ ...p, coalition: 3 })) : traffic?.evalLua(call.request.lua) ?? sea?.evalLua(call.request.lua) ?? deck?.evalLua(call.request.lua) ?? null;
      if (answer) cb(null, { json: JSON.stringify(JSON.stringify(answer)) });
      else cb({ code: grpc.status.UNIMPLEMENTED, details: 'the fake DCS evaluates only the SOT load, its nav points and the traffic\'s Lua' });
    },
  });
  server.addService(world.service, {
    GetTheatre: (_call, cb) => cb(null, { theatre }),
    GetAirbases: (_call, cb) => cb(null, { airbases: [{
      name: 'Incirlik', display_name: 'Incirlik', category: 'AIRBASE_CATEGORY_AIRDROME', coalition: 'COALITION_BLUE',
      position: { lat: 37.0, lon: 35.42, alt: 70 },
    }] }),
  });
  await new Promise((resolve, reject) => server.bindAsync(`127.0.0.1:${port}`, grpc.ServerCredentials.createInsecure(), (err) => (err ? reject(err) : resolve())));
  const setUnit = ({ id, name = `UNIT${id}`, callsign = name, type = 'F-16C_50', lat, lon, altM, heading = 0, course = heading, speed = 150, climb = 0, category = 'AIRPLANE', player = null }) => {
    const msg = { time: 0, unit: {
      id, name, callsign, coalition: 'COALITION_BLUE', type, ...(player ? { player_name: player } : {}),
      position: { lat, lon, alt: altM, u: 0, v: 0 },
      orientation: { heading, yaw: heading, pitch: 0, roll: 0 },
      velocity: { heading: course, speed, velocity: { x: 0, y: climb, z: 0 } },
      group: { id, name: `G-${name}`, coalition: 'COALITION_BLUE', category: `GROUP_CATEGORY_${category}` },
      number_in_group: 1,
    } };
    live.set(id, msg);
    for (const call of streams) call.write(msg);
  };
  const removeUnit = (id) => {
    const name = live.get(id)?.unit.name;
    if (!live.delete(id)) return;
    for (const call of streams) call.write({ time: 0, gone: { id, name } });
  };
  const flown = new Set(); // the traffic's units DCS reported last
  const flying = traffic && setInterval(() => {
    const now = traffic.step(STEP_S);
    for (const id of flown) if (!now.some(a => a.id === id)) { removeUnit(id); flown.delete(id); }
    for (const a of now) { flown.add(a.id); setUnit({ ...a, altM: a.alt, speed: a.groundSpeed }); }
  }, STEP_S * 1000);
  const showShips = () => {
    for (const [name, { id, type }] of shipTypes) {
      const s = sea.ships.get(name);
      setUnit({ id, name, type, category: 'SHIP', lat: s.lat, lon: s.lon, altM: DECK_LEVEL_M, heading: s.headingDeg, speed: s.kt * MS_PER_KT });
    }
  };
  const sailing = sea && setInterval(() => { sea.step(); showShips(); }, STEP_S * 1000);
  return {
    setUnit,
    removeUnit,
    /** crc-sync's traffic in this DCS (fake-dcs-aircraft.js), null without `aircraft`. */
    traffic,
    /** The ships, null without `ships`: add(name, type, { lat, lon, headingDeg, kt }), of(name) where one is now. */
    deck, // the cold jets on her deck (crc-sync tests/helpers/fake-dcs-deck.js)
    ships: sea && {
      add(name, type, at) { sea.add(name, at); shipTypes.set(name, { id: FIRST_SHIP_ID + shipTypes.size, type }); showShips(); },
      sail: (name, way) => { sea.ships.get(name).way = way; },
      of: (name) => sea.ships.get(name) ?? null,
    },
    streams: () => streams.size,
    stop: () => new Promise((resolve) => {
      clearInterval(flying);
      clearInterval(sailing);
      for (const call of [...streams, ...events]) { try { call.end(); } catch (_) { /* gone */ } }
      server.tryShutdown(() => resolve());
    }),
  };
}

/**
 * The fake DCS for a whole spec file, on this lane's port: started before the file's first test, stopped after its last.
 * For a spec whose subject needs a theater (D10, docs/adr/0168): with none the transition altitude is unknown and every
 * altitude is plain feet, so FL text and indicated altitudes only exist once the SOT has named the theater from DCS.
 * `opts` are startFakeDcs's. Returns a getter for the running fake (its `setUnit`, ...).
 */
function useFakeDcs(test, opts = {}) {
  const lane = Number(process.env.E2E_LANE || 0);
  let fake = null;
  test.beforeAll(async () => { fake = await startFakeDcs(fakeDcsPort(3010 + lane), opts); });
  test.afterAll(async () => { if (fake) await fake.stop(); fake = null; });
  return () => fake;
}

/**
 * Waits until the page has the theater crc-sync loaded from the SOT, with its transition altitude (the `theater` frame).
 * crc-sync is reset before every test, so every test that needs the theater waits for it after it opens the page.
 */
async function waitForTheater(page, expect, { theatre = 'Syria', timeout = 20000 } = {}) {
  await expect.poll(() => page.evaluate(() => ({ theater: crc.airspaceLayer.currentTheater(), ta: crc.settings.settings.transitionAltFt })), { timeout })
    .toEqual({ theater: theatre, ta: expect.any(Number) });
}

module.exports = { startFakeDcs, fakeDcsPort, useFakeDcs, waitForTheater };
