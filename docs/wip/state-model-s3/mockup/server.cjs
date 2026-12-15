'use strict';
// THROWAWAY. crc-sync's real flight store, wire and grammar over the shipped facility files, with simple made-up traffic.
const { createDirectory } = require('../../../../crc-sync/src/facility/directory.js');
const { createFlightStore } = require('../../../../crc-sync/src/flight-runtime/store/flight-store.js');
const { createFlightWire } = require('../../../../crc-sync/src/flight-runtime/wire/index.js');
const { CodeAllocator } = require('../../../../crc-sync/src/efsp/code-allocator.js');
const { isSharedCode } = require('../../../../crc-sync/src/efsp/us-special-codes.js');
const { apply: engineApply } = require('../../../../crc-sync/src/flight/engine/apply.js');
const { parseEntry } = require('../../../../crc-sync/src/flight/grammar/index.js');
const shipped = require('../../../../crc-sync/config/efsp-facility-incirlik.json');
const incirlik = { ...shipped, create: [...new Set([...shipped.create, 'LC', 'AP'])], sections: { ...shipped.sections, LC: [...shipped.sections.LC, 'transit'] } };   // H281, the shipped file changes in stage 3
const center = require('../../../../crc-sync/config/efsp-facility-center.json');

const FIXES = { TARSU: [-18, -4], MANAZ: [-34, 12], KEMER: [-44, -20], ADANA: [-6, -3], KUZEY: [4, 22], ERKIN: [30, 10] };
const PLANS = {
  P1: { route: 'DCT TARSU UL620 MANAZ DCT ADANA DCT', altitude: 'FL240', departure: 'LTAG', destination: 'LTAG', eobt: 10 },
  P2: { route: 'DCT TARSU UL620 MANAZ UM688 KEMER DCT', altitude: 'FL310', departure: 'LTAG', destination: 'LCRA', eobt: 15 },
  P3: { route: 'DCT TARSU DCT MANAZ DCT KEMER DCT TARSU DCT', altitude: 'FL220', departure: 'LTAG', destination: 'LTAG', eobt: 5 },
  P4: { route: 'DCT ERKIN DCT', altitude: 'FL180', departure: 'LTAG', destination: 'LTAG', eobt: 0 },
  P5: { route: 'DCT MANAZ DCT TARSU DCT', altitude: 'FL230', departure: 'LLRD', destination: 'LTAG', eobt: -50 },
  P6: { route: 'DCT KEMER UL620 TARSU DCT', altitude: 'FL250', departure: 'LLRD', destination: 'LTAG', eobt: -45 },
};

function createMock() {
  const DAY = Date.UTC(2026, 5, 10);
  const T0 = DAY + (14 * 60 + 20) * 60000;
  const t0 = Date.now();
  let skew = 0;
  const clock = { now: () => T0 + (Date.now() - t0) + skew };
  const wallClock = { now: () => Date.now() + skew };
  const directory = createDirectory([{ config: incirlik }, { config: center }]);
  const tracks = new Map();   // flightId -> { x, y (NM from LTAG), hdg, kt, alt }
  const D = directory;
  const cross = (from) => (from === 'AP' ? [{ from, to: 'CTR', flow: 'outbound', ...D.outboundOf('AP'), ...D.inboundOf('CTR') }]
    : from === 'CTR' ? [{ from, to: 'AP', flow: 'inbound', ...D.outboundOf('CTR'), ...D.inboundOf('AP') }] : []);
  const RWY = { 'LTAG/05': 52.7, 'LTAG/23': 232.7 };
  const trackView = (t) => ({ lat: 37 + t.y / 60, lon: 35.43 + t.x / 48, altFt: t.alt, aglFt: Math.max(0, t.alt - 240), airborne: t.air, courseDeg: t.hdg,
    turning: false, fafNm: () => null, highAltApproach: null, belowMissedAlt: null,
    finalNm: (end) => { const c = (RWY[end] + 180) * Math.PI / 180; const along = t.x * Math.sin(c) + t.y * Math.cos(c); const off = Math.abs(t.x * Math.cos(c) - t.y * Math.sin(c)); return along > 0 && off < 2 ? along : null; } });
  const lookupsFor = (world) => ({
    isPosition: D.isPosition, roleOf: D.roleOf, positionsWithRole: D.positionsWithRole, facilityOf: D.facilityOf, mayCreate: D.mayCreate,
    staffed: () => true, routes: (from, id) => [...D.transfersFrom(from), ...(id && tracks.get(id)?.air ? cross(from) : [])],
    isFix: (n) => Object.hasOwn(FIXES, n), fieldOf: D.fieldOf, runwayEnds: D.runwayEnds, fieldsOf: D.fieldsOf, towered: D.towered,
    runwayOwner: D.runwayOwner, movementAreaOwner: D.movementAreaOwner, releaseOwner: D.releaseOwner, luawRules: D.luawRules,
    planTarget: () => null,
    filedPlan: (id) => { const p = PLANS[world.flights[id]?.planRef?.split(':').pop()]; return p ? { departure: p.departure, destination: p.destination } : null; },
    daylight: () => 'DAY', track: (id) => (tracks.has(id) ? trackView(tracks.get(id)) : null), inAirspace: () => false, isSharedCode,
  });
  const logs = [];
  const log = { warn: (...a) => logs.push(a), error: (...a) => logs.push(a), info() {} };
  const codes = new CodeAllocator({ clock: wallClock });
  const store = createFlightStore({ env: { CRCSYNC_STATE_DIR: '/state', CRCSYNC_CONFIG_DIR: '/config' }, clock, wallClock, directory, lookupsFor, log, signOnGraceMs: 0, codeAllocator: codes });
  const filedOf = (id) => {
    const p = PLANS[store.world().flights[id]?.planRef?.split(':').pop()];
    return p ? { route: p.route, altitude: p.altitude, departure: p.departure, destination: p.destination, eobtReal: T0 + p.eobt * 60000, eobtMission: T0 + p.eobt * 60000 } : null;
  };
  const hats = new Map();
  const staffing = { hatsOf: (c) => [...(hats.get(c) ?? [])].sort() };
  const wire = createFlightWire({ store, staffing, directory, codes, lookupsFor, clock, wallClock,
    planLink: { filedOf, planNoteOf: () => null, adopt: ({ create }) => create }, feed: { bindByHand: () => true } });
  let n = 0;
  const send = (session, type, body) => wire.handle(session, { type, version: 1, clientMutationId: `m${++n}`, ...body }).ack;

  const ctxOf = (world, extra) => ({ now: clock.now(), lookups: lookupsFor(world), world, nextId: (p) => `${p}999999`, source: 'controller', ...extra });

  /** The entry's outcome without applying it: null when accepted, else the refusal. */
  function check(session, hat, subjectId, text) {
    const world = store.world();
    const ctx = ctxOf(world, { subjectId, hat });
    const sessionHats = staffing.hatsOf(session.controllerId);
    const p = parseEntry(text, ctx);
    if (p.refusal) return p;
    const base = { source: 'controller', hat, sessionHats };
    const rec = world.flights[subjectId] ?? world.places[subjectId];
    const input = p.answer !== undefined ? { ...base, answer: p.answer, requestId: p.requestId, args: {} }
      : { ...base, subjectId, ...p, ...(p.fact ? { basedOnVersion: rec.facts[p.fact]?.version ?? 0 } : p.relationId ? { basedOnVersion: world.relations[p.relationId].version } : {}) };
    const out = engineApply(world, input, ctx);
    return out.refusal ? out : { fact: p.fact ?? p.relation ?? 'answer' };
  }

  /** The words the engine would take now from `hat` on the subject: [{ text, fact, open }]; `open` = more to type. */
  function entriesFor(session, hat, subjectId) {
    const world = store.world();
    const fl = world.flights[subjectId];
    const tries = [];
    const add = (text, sample) => tries.push({ text, sample: sample ?? text, open: sample !== undefined });
    if (!fl) ['AUTO', 'RQD', 'OPEN', 'CLSD', 'WORKS', 'INSP'].forEach(w => add(w));
    else {
      const own = fl.facts.surface.values.runwayEnd ?? fl.facts.lateral.values.approach?.runwayEnd ?? (fl.facts.surface.values.holdShort ?? [])[0];
      const ends = own ? [own.split('/')[1]] : ['05', '23'];
      const all = ['05', '23'];
      const fixes = [...new Set([...(fl.facts.lateral.values.route ?? []), ...(filedOf(subjectId)?.route.split(' ') ?? [])])].filter(x => FIXES[x]);
      ['CAF', 'REL', 'CXT', 'LND', 'PRK', 'AB', 'GA', 'CL', 'RC', 'RTERM', 'CI', 'PU', 'RH', 'RON', 'CXA', 'MA', 'OTP', 'CVIA', 'DVIA', 'RNS', 'CXL', 'INIT', 'IFR', 'SVFR', 'VFR', 'FF', 'RST', 'ROS', 'CLC', 'CLB', 'MINFUEL', 'PAN', 'MAYDAY', 'NORM', 'UN', 'SB', 'MT'].forEach(w => add(w));
      add('CLR ', 'CLR DCT TARSU DCT'); add('HOLD ', 'HOLD 5'); add('V', 'REL V2359');
      add('TX ', 'TX A'); ends.forEach(e => { add(`HS ${e}`); add(`LUAW ${e}`); add(`CTO ${e}`); add(`CONT ${e}`); add(`L ${e}`); add(`TG ${e}`); add(`SG ${e}`); add(`LA ${e}`); add(`OPT ${e}`); });
      for (const a of ['ILS', 'PA', 'SA', 'VA', 'CT', 'TA']) (fl.facts.lateral.values.approach ? ends : all).forEach(e => add(`${a} ${e}`));
      for (const p of ['OPS', 'CD', 'GC', 'LC', 'AP', 'PAR', 'CTR']) { if (p !== hat) { add(`FC ${p}`); add(`MON ${p}`); add(`HO ${p}`); add(`PO ${p}`); } }
      for (const f of fixes) { add(`DCT ${f}`); add(`H ${f} `, `H ${f} NDE`); add(`CR ${f} `, `CR ${f} 100`); }
      add('FH', 'FH090'); add('TL', 'TL090'); add('TR', 'TR090'); add('S', 'S250'); add('PD', 'PD050'); add('CRZ', 'CRZ050'); add('B', 'B050070'); add('EXP', 'EXP240'); add('RTE ', 'RTE DCT TARSU DCT'); add('CO ', 'CO X');
      ['DOWNWIND', 'BASE', 'FINAL'].forEach(l => add(`PAT ${l}`)); add('#', '#2');
      for (const o of Object.values(world.flights)) if (o.id !== fl.id && o.life.state === 'ACTIVE' && tracks.get(o.id)?.air && tracks.get(fl.id)?.air) { add(`FLW ${o.callsign}`); add(`VS ${o.callsign} T`); add(`VS ${o.callsign} P`); add(`MARSA ${o.callsign}`); add(`FORM ${o.callsign}`); }
    }
    return tries.map(t => ({ ...t, out: check(session, hat, subjectId, t.sample) })).filter(t => !t.out.refusal).map(({ text, open, out }) => ({ text, open, fact: out.fact }));
  }

  // ---- made-up traffic ----
  const world = (subjectId, fact, kind, args = {}) => store.apply({ source: 'world', subjectId, fact, kind, args });
  const seen = new Map();   // flightId -> { state, at } of the surface fact
  const rad = Math.PI / 180;
  const turn = (a, b, max) => { const d = ((b - a + 540) % 360) - 180; return (a + Math.max(-max, Math.min(max, d)) + 360) % 360; };
  function steer(f, t) {
    const L = f.facts.lateral; const V = f.facts.vertical.values;
    const ap = L.state === 'APPROACH_CLEARED' ? L.values.approach.runwayEnd : f.facts.surface.state === 'CLEARED_TO_LAND' ? f.facts.surface.values.runwayEnd : null;
    let to = t.hdg; let alt = V.alt !== null && V.alt !== undefined ? V.alt * 100 : t.dep ? 5000 : t.alt;
    if (ap) {
      const c = RWY[ap] * rad; const along = -(t.x * Math.sin(c) + t.y * Math.cos(c)); const aim = Math.max(0, along - 3);
      to = (Math.atan2(-aim * Math.sin(c) - t.x, -aim * Math.cos(c) - t.y) / rad + 360) % 360;
      if (along < 12) alt = Math.min(alt, 240 + Math.max(0, along) * 318);
    } else if (L.state === 'VECTORED' && typeof L.values.heading === 'number') to = L.values.heading;
    else if (L.state === 'DIRECT' || L.state === 'ROUTE') {
      const fix = L.state === 'DIRECT' ? L.values.fix : (L.values.route ?? []).find(x => FIXES[x]) ?? t.next;
      if (FIXES[fix]) to = (Math.atan2(FIXES[fix][0] - t.x, FIXES[fix][1] - t.y) / rad + 360) % 360;
    }
    t.hdg = turn(t.hdg, to, 12); t.alt += Math.max(-400, Math.min(400, alt - t.alt));
  }
  const FAST = 5;
  function tick() {
    for (const f of Object.values(store.world().flights)) {
      if (f.life.state !== 'ACTIVE') continue;
      const s = f.facts.surface; const t = tracks.get(f.id); const was = seen.get(f.id);
      if (!was || was.state !== s.state) seen.set(f.id, { state: s.state, at: Date.now() });
      const age = Date.now() - (seen.get(f.id)?.at ?? Date.now());
      if (!t) continue;
      if (s.state === 'TAXIING' && age > 8000 && s.values.holdShort.length === 1) world(f.id, 'surface', 'holdShort', { runwayEnd: s.values.holdShort[0] });
      if (s.state === 'CLEARED_FOR_TAKEOFF' && age > 6000) { const end = s.values.runwayEnd; Object.assign(t, { air: true, dep: true, hdg: RWY[end], x: 0, y: 0, alt: 900, kt: 300 }); world(f.id, 'surface', 'airborne'); }
      if (t.air) {
        steer(f, t);
        t.x += Math.sin(t.hdg * rad) * t.kt / 3600 * FAST; t.y += Math.cos(t.hdg * rad) * t.kt / 3600 * FAST;
        if (s.state === 'CLEARED_TO_LAND' && Math.hypot(t.x, t.y) < 1) {
          if (s.values.landingType === 'LOW_APPROACH') world(f.id, 'surface', 'airborne');
          else { Object.assign(t, { air: false, alt: 240, kt: 0 }); world(f.id, 'surface', 'landed'); }
        }
      }
    }
    store.recheck();
  }

  // ---- the picture the mockup opens with ----
  const boot = { controllerId: 'boot' };
  const ALL = ['OPS', 'CD', 'GC', 'LC', 'AP', 'PAR', 'CTR'];
  function as(hat, id, text) {
    hats.set('boot', [hat]);
    const c = check(boot, hat, id, text);
    if (c.refusal) throw new Error(`setup ${hat} ${id} ${text}: ${JSON.stringify(c)}`);
    const rec = store.world().flights[id] ?? store.world().places[id];
    const a = send(boot, 'flight-entry', { hat, subjectId: id, text, ...(rec.facts[c.fact] ? { basedOnVersion: rec.facts[c.fact].version } : {}) });
    if (!a.ok) throw new Error(`setup ${hat} ${id} ${text}: ${JSON.stringify(a.refusal)}`);
  }
  function grant(hat, id) {
    hats.set('boot', [hat]);
    const r = Object.values(store.world().requests).find(x => x.subjectId === id && x.to === hat && x.state === 'OPEN');
    const a = send(boot, 'flight-answer', { hat, requestId: r.id, answer: 'grant' });
    if (!a.ok) throw new Error(`setup grant ${hat} ${id}: ${JSON.stringify(a.refusal)}`);
  }
  const give = (from, to, id) => { as(from, id, `FC ${to}`); grant(to, id); };
  function post(callsign, plan, type, holder = 'OPS') {
    const out = store.apply({ source: 'world', create: { callsign, rules: 'IFR', planRef: `dd1801:${plan}`, holder, plan: 'FILED', aircraft: { type, wake: 'L', military: true }, beacon: codes.allocate(callsign), airborne: holder === 'CTR' } });
    if (!out.ok) throw new Error(`post ${callsign}: ${JSON.stringify(out.refusal)}`);
    const id = out.item.cause.subjectId;
    tracks.set(id, { x: 0, y: 0, hdg: 53, kt: 0, alt: 240, air: false });
    return id;
  }
  function create(hat, callsign, rules, airborne, type, at) {
    hats.set('boot', [hat]);
    const a = send(boot, 'flight-create', { hat, callsign, rules, airborne, aircraft: { type, wake: 'L' } });
    if (!a.ok) throw new Error(JSON.stringify(a));
    const f = Object.values(store.world().flights).find(x => x.callsign === callsign);
    tracks.set(f.id, at);
    return f.id;
  }
  function setup() {
    const v11 = post('VIPER11', 'P1', 'F16'); give('OPS', 'CD', v11);
    post('JEDI41', 'P2', 'F15E');
    const s51 = post('SABER51', 'P3', 'F16'); give('OPS', 'CD', s51); as('CD', s51, 'CAF'); as('CD', s51, 'FC GC');
    const c21 = post('COBRA21', 'P2', 'F16'); give('OPS', 'CD', c21); as('CD', c21, 'CAF'); give('CD', 'GC', c21); as('GC', c21, 'TX A B HS 05'); as('GC', c21, 'HS 05'); give('GC', 'LC', c21); as('LC', c21, 'CI');
    const r71 = post('RAZOR71', 'P4', 'F16'); give('OPS', 'CD', r71); as('CD', r71, 'CAF'); give('CD', 'GC', r71); as('GC', r71, 'TX A B HS 05');
    const h31 = post('HAWK31', 'P5', 'F15E', 'CTR'); tracks.set(h31, { x: -14, y: -22, hdg: 60, kt: 280, alt: 6000, air: true, next: 'TARSU' });
    as('CTR', h31, 'RC'); as('CTR', h31, '060'); give('CTR', 'AP', h31); as('AP', h31, 'CI'); as('AP', h31, 'FH060'); as('AP', h31, '040');
    const r61 = post('RAPTOR61', 'P6', 'F22', 'CTR'); tracks.set(r61, { x: -38, y: -14, hdg: 70, kt: 320, alt: 12000, air: true, next: 'TARSU' });
    as('CTR', r61, 'RC'); as('CTR', r61, '110'); as('CTR', r61, 'FC AP');
    const d31 = post('DUKE31', 'P5', 'F16', 'CTR'); tracks.set(d31, { x: -11, y: -8.4, hdg: 53, kt: 220, alt: 3200, air: true });
    as('CTR', d31, 'RC'); as('CTR', d31, '040'); give('CTR', 'AP', d31); as('AP', d31, 'CI'); as('AP', d31, 'ILS 05'); as('AP', d31, 'FC LC');
    const b41 = create('CTR', 'BUSTER41', 'VFR', true, 'T6', { x: 6, y: 18, hdg: 200, kt: 180, alt: 4500, air: true });
    as('CTR', b41, 'RC'); as('CTR', b41, 'FF'); give('CTR', 'AP', b41); as('AP', b41, 'CI');
    hats.delete('boot');
  }
  setup();

  return {
    ALL, FIXES, directory, store, tracks, logs, clock, check, entriesFor, tick, send, post, PLANS,
    session: (id, list) => { hats.set(id, list); return { controllerId: id }; },
    setHats: (id, list) => hats.set(id, list),
    view: (session) => wire.snapshotFor(session),
    skip: (ms) => { skew += ms; },
  };
}
module.exports = { createMock };
