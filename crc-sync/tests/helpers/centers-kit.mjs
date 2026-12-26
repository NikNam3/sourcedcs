// Invented Centers with the real flight runtime behind them, for the automatic Center and the traffic (src/automation/,
// src/traffic/). Four Centers cut the sky by longitude, from the ground up: WEST 26-30, MID 30-34, EAST 34-38, all between
// 30 and 37 north, and NORTH above them (26-38, 37-40). Outside is nobody's. One degree of longitude at 35 north is 49 NM,
// about 6 minutes at 480 kt.
// With `sectors` there is a fifth Facility south of them (24-30), C_ACC, of three sectors in a row that combine: SEC_A 26-30,
// SEC_B 30-34, SEC_C 34-38.
// `approaches`, `{ pos, center, lat, lon, nm, topFt }` each, are airspace of an approach Position cut out of a Center's.
// `centersKit()` is the runtime on a temp state directory with clocks the test moves; `dir` starts it again on the same
// files. `flyingKit()` adds pilots and the automatic controller: `fly()` makes a strip and its aircraft, `run(s)` lets a
// number of seconds pass, `acts` lists what the automatic controller did, `[position, what]`.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createDirectory } = require('../../src/facility/directory.js');
const { createFlightRuntime } = require('../../src/flight-runtime/index.js');
const { fixAt } = require('../../src/flight-runtime/track-geometry.js');
const { createWhoWorks } = require('../../src/flight-runtime/who-works.js');
const { CodeAllocator } = require('../../src/codes/code-allocator.js');
const { PositionStore } = require('../../src/positions/position-store.js');
const TrackStore = require('../../src/tracks.js');
const { FLYING } = require('../../src/traffic/phase.js');
const { createAutomation } = require('../../src/automation/index.js');
const { follow } = require('../../src/traffic/fly.js');
const { asTrack } = require('../../src/traffic/as-track.js');
const { haversineM } = require('../../src/geo.js');

export const GRACE_MS = 15_000;
export const START = Date.UTC(2026, 11, 16, 10, 0);
const FT_PER_M = 1 / 0.3048;

const BOXES = [
  ['WEST', 30, 37, 26, 30],
  ['MID', 30, 37, 30, 34],
  ['EAST', 30, 37, 34, 38],
  ['NORTH', 37, 40, 26, 38],
];
const SECTORS = [
  ['A', 24, 30, 26, 30],
  ['B', 24, 30, 30, 34],
  ['C', 24, 30, 34, 38],
];
const COMBINES = { SEC_A: ['SEC_B'], SEC_B: ['SEC_A', 'SEC_C'], SEC_C: ['SEC_B'] };
export const CENTERS = BOXES.map(([name]) => `CTR_${name}`);

/** The Center whose airspace holds the point, or null. */
export const centerAt = ({ lat, lon }) => {
  const holds = ([, s, n, w, e]) => lat >= s && lat < n && lon >= w && lon < e;
  const box = BOXES.find(holds);
  return box ? `CTR_${box[0]}` : null;
};
/** The sector of C_ACC whose airspace holds the point, or null. */
export const sectorAt = ({ lat, lon }) => {
  const box = SECTORS.find(([, s, n, w, e]) => lat >= s && lat < n && lon >= w && lon < e);
  return box ? `SEC_${box[0]}` : null;
};

export const POINTS = Object.freeze([
  ['WESTA', 35, 28], ['WESTB', 35, 29.9], ['WTURN', 36.5, 28.9], ['MIDAA', 35, 32], ['MIDBB', 35, 33.9],
  ['EASTA', 35, 36], ['OUTER', 35, 39], ['SECAA', 27, 28], ['SECBB', 27, 32], ['SECCC', 27, 36],
].map(([name, lat, lon]) => Object.freeze({ name, lat, lon, boundary: false, entry: null, exit: null })));

/** The facility file of an invented Center, as createDirectory takes it. */
const fileOf = (name, i) => {
  const pos = `CTR_${name}`;
  return { config: { facility: `C_${name}`, displayOrder: i + 1, positions: [pos], positionRoles: { [pos]: 'CTR' },
    sections: { [pos]: ['inbound', 'outbound', 'transit'] }, create: [pos], file: [], fields: {}, transfers: [],
    outbound: { [pos]: { released: true, frequency: 'contact' } }, inbound: { [pos]: { controlAt: 'CHECK_IN' } },
    consolidation: {}, positionClasses: { [pos]: 'CIVIL_ATC' }, positionLetters: { [pos]: name[0] }, positionRadars: { [pos]: [] },
    frequencyOwners: [], positionServices: { [pos]: [] }, planFields: [] } };
};

/** The facility file of the three sectors. */
function sectorsFile() {
  const positions = SECTORS.map(([name]) => `SEC_${name}`);
  const each = (v) => Object.fromEntries(positions.map(p => [p, v]));
  const { config } = fileOf('ACC', BOXES.length);
  return { config: { ...config, positions, positionRoles: each('CTR'), sections: each(['inbound', 'outbound', 'transit']), create: positions,
    outbound: each({ released: true, frequency: 'contact' }), inbound: each({ controlAt: 'CHECK_IN' }), combinesWith: COMBINES,
    positionClasses: each('CIVIL_ATC'), positionLetters: Object.fromEntries(SECTORS.map(([name]) => [`SEC_${name}`, name])),
    positionRadars: each([]), positionServices: each([]) } };
}

/** The facility files' contents, one per Center. */
export const facilityFiles = () => BOXES.map(([name], i) => fileOf(name, i).config);

/** The Centers' airspace as the SOT's records. */
export const airspaceRecords = () => BOXES.map(([name, s, n, w, e]) => {
  const airspaceId = `C-${name}`;
  return { key: `Syria/${airspaceId}`, version: 1, record: { airspaceId, theater: 'Syria', kind: 'JURISDICTION', name, controllingPositionId: null,
    sourceText: null, origin: { from: 'HAND', id: null }, handSet: [], airspaceClass: null, vfrService: null, floor: null, ceiling: null,
    geometry: { source: 'POLYGON', points: [[s, w], [s, e], [n, e], [n, w]] }, ownerPositionIds: [`CTR_${name}`], excludes: [] } };
});

/** The one airspace reader's answers over the boxes. */
const airspacesOf = (positionAt, approaches) => ({
  state: () => 'OK', version: () => 'boxes', all: () => [], get: () => null, running: () => [], coming: () => [], booking: () => null,
  isInside: () => null, inSurfaceArea: () => false, routeFixes: () => [], ownersAround: (pos) => approaches.filter(a => a.pos === pos).map(a => a.center),
  jurisdictionAt(p) {
    const pos = approaches.find(a => p.altFt < a.topFt && haversineM(a.lat, a.lon, p.lat, p.lon) < a.nm * 1852)?.pos ?? positionAt(p);
    return pos && { airspaceId: pos, name: pos, positionIds: [pos], airspaceClass: null };
  },
});

export function centersKit({ dir = fs.mkdtempSync(path.join(os.tmpdir(), 'centers-')), now = START, wall = 1_000_000, points = POINTS, sectors = false, fields = [], approaches = [], procedureOf, pilotVoices, networksOf, sot = null } = {}) {
  const t = { now, wall };
  const logs = [];
  const log = { warn: (m, d) => logs.push([m, d]), error: (m, d) => logs.push([m, d]), info: (m, d) => logs.push([m, d]) };
  const directory = createDirectory([...BOXES.map(([name], i) => fileOf(name, i)), ...(sectors ? [sectorsFile()] : []), ...fields]);
  const wallClock = { now: () => t.wall };
  const clock = { now: () => t.now, source: 'SOT' };
  const positionStores = new Map(directory.facilityIds().map(f => [f, new PositionStore(directory.positionsOf(f))]));
  const codeAllocator = new CodeAllocator({ clock: wallClock });
  const trackStore = new TrackStore();
  const playerCodes = new Map();
  const mission = { current: { airports: [], waypoints: [] } };
  const published = { points };
  const env = { CRCSYNC_STATE_DIR: dir };
  const flight = createFlightRuntime({ env, directory, kept: { positionStores, codeAllocator }, airspaces: airspacesOf(p => centerAt(p) ?? (sectors ? sectorAt(p) : null), approaches),
    publishedPoints: { version: () => published.points.length, all: () => published.points }, trackStore,
    transponders: { transponderOf: (tr) => { const code = tr.simulated ? tr.squawk : playerCodes.get(tr.id); return code ? { code } : null; } },
    convergenceAt: () => 0, pressureAltFt: (altM) => altM * FT_PER_M, missionData: () => mission.current, clock, wallClock,
    signOnGraceMs: GRACE_MS, sot, procedureOf, ...(networksOf ? { networks: networksOf(directory) } : {}), ...(pilotVoices ? { pilotVoices } : {}), log });
  const startedWall = wall;
  const whoWorks = createWhoWorks({ staffed: flight.staffing.staffed, coverOf: flight.lookupsFor.cover.coverOf, roleOf: directory.roleOf,
    startGraceOver: () => t.wall >= startedWall + GRACE_MS });
  const signedOn = (pos, on) => positionStores.get(directory.facilityOf(pos)).setSignedOnPositions(`user ${pos}`, `user ${pos}`, on ? [pos] : []);
  /** One controller at every Position of `posns`; those they had before and are not named are signed off. */
  const work = (controller, ...posns) => positionStores.forEach((store, f) => store.setSignedOnPositions(controller, controller, posns.filter(p => directory.facilityOf(p) === f)));
  return {
    work, dir, env, t, logs, log, clock, wallClock, directory, positionStores, trackStore, playerCodes, mission, published, flight, whoWorks,
    pointOf: (name) => fixAt(flight.pointIndex(), name),
    signOn: (...posns) => posns.forEach(p => signedOn(p, true)),
    signOff: (...posns) => posns.forEach(p => signedOn(p, false)),
    /** What a controller at `pos` types on the flight. */
    type: (pos, subjectId, text) => flight.commands.enter({ hat: pos, sessionHats: [pos], subjectId, text }),
    answer: (pos, requestId, answer, args) => flight.commands.answer({ hat: pos, sessionHats: [pos], requestId, answer, args }),
    record: (id) => flight.store.world().flights[id],
    /** The flight's open handoff offer, or undefined. */
    offer: (id) => Object.values(flight.store.world().requests).find(r => r.subjectId === id && r.fact === 'control' && ['OPEN', 'STANDING_BY'].includes(r.state)),
    /** The refusals logged of what the automatic controller typed. */
    refusals: () => logs.filter(([m]) => m === 'automatic controller refused').map(([, d]) => d.refusal),
  };
}

/** The kit after the start's grace, with pilots and the automatic controller (see the head). */
export function flyingKit(options) {
  const k = centersKit(options);
  k.t.wall += GRACE_MS;
  const acts = [];
  const aircraft = new Map(); // flight id -> { ac, player }
  const over = { refuse: null, tries: 0 };
  const recorded = (kind, what) => (c) => {
    over.tries += 1;
    const out = over.refuse ? { ok: false, refusal: { refusal: over.refuse } } : k.flight.commands[kind](c);
    if (out.ok) acts.push([c.hat, what(c)]);
    return out;
  };
  const automation = createAutomation({ whoWorks: k.whoWorks, commands: { enter: recorded('enter', c => c.text), answer: recorded('answer', c => c.answer) },
    lookupsFor: k.flight.lookupsFor, store: k.flight.store, pointOf: k.pointOf, areas: k.flight.lookupsFor.areas, directory: k.directory,
    lostS: () => null, clock: k.clock, log: k.log });

  const must = (out) => { if (!out.ok) throw new Error(JSON.stringify(out.refusal)); return out; };

  /** A strip at `pos` cleared over `route`, and its aircraft at `at` on heading `hdg`. */
  function fly({ callsign = 'TEST1', pos, route, at, hdg = 90, level = 350, kt = 480, player = false, aircraft: kind }) {
    const id = must(k.flight.commands.create({ hat: pos, sessionHats: [pos], callsign, rules: 'IFR', airborne: true, ...(kind ? { aircraft: kind } : {}) })).flightId;
    must(k.type(pos, id, `C VIA ${route.join(' ')}`));
    must(k.type(pos, id, String(level)));
    aircraft.set(id, { player, ac: { id: callsign, flightId: id, cruiseKt: kt, ...at, levelFt: level * 100, hdg, kt, flown: null, field: null, step: FLYING } });
    return id;
  }

  function second() {
    k.t.now += 1000;
    k.t.wall += 1000;
    for (const [id, a] of aircraft) {
      const f = k.record(id);
      if (!f || f.life.state !== 'ACTIVE') { aircraft.delete(id); continue; }
      a.ac = follow(a.ac, f.facts, { pointOf: k.pointOf, magVarAt: () => 0 }, 1);
      const track = asTrack(a.ac, { callsign: f.callsign, type: 'A320', code: f.beacon, convergenceAt: () => 0, altMFor: (ft) => ft / FT_PER_M });
      if (a.player) { k.playerCodes.set(track.id, f.beacon); track.simulated = false; }
      k.trackStore.update(track);
    }
    k.flight.feed.tick();
    k.flight.tickers.find(x => x.name === 'own-sectors')?.tick();
    automation.tick();
  }

  /** `s` seconds pass, or fewer: until `done()` holds. @returns {boolean} whether it held */
  function run(s, done = () => false) {
    for (let i = 0; i < s; i++) { second(); if (done()) return true; }
    return false;
  }

  return { ...k, acts, over, automation, fly, run, acOf: (id) => aircraft.get(id).ac,
    /** The aircraft is no more, its strip stays. */
    vanish(id) { k.trackStore.remove(`sim:${aircraft.get(id).ac.id}`); aircraft.delete(id); } };
}
