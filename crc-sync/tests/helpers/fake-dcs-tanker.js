'use strict';

/* DCS as the tanker's pilot sees it (src/flight-runtime/ships/tanker/dcs-tanker-lua.js): takes its Lua, and flies. On deck until it is started,
 * two minutes to the catapult (measured), then the way it has, at most 2.6 degrees a second round, at the airspeed of the next point in the wind. Sent
 * home it is away for `homeSec`, comes down her final, stands in the wires for a while, then on its spot. A new way while a jet is on the hose throws it off: `thrown` counts them.
 * No Lua runs: names and numbers are read from the text. */

const { bearingDeg, haversineM, projectPos } = require('../../src/geo.js');
const { overGround, headingFor } = require('../../src/wind.js');

const MS_PER_KT = 0.514444;
const NM = 1852;
const LB = 2.20462;
const FULL_KG = 6881;
const OBJECT_IDS = 16_000_000, SHIP_OBJECT = 77;
const norm = (deg) => ((deg % 360) + 360) % 360;

/** @param {{ her: () => object, wind: { eastKt, northKt }, onDeck: (ship, held: number) => Place, onFinal: (ship, nm) => Place, homeSec? }} d */
function createFakeTankers({ her, wind, onDeck, onFinal, homeSec = 600 }) {
  const planes = new Map(); // group name -> what stands or flies
  const asked = [];
  const f = { planes, asked, spots: 4, appears: true, answers: true, needsHook: false, recoveryCase: 1, knowsApproach: true, knowsFinal: true, hook: { canTaxi: () => true, letTaxi, canSetApproach: () => f.knowsApproach, askCase, setApproach, canHoldFinal: () => f.knowsFinal, holdFinal }, thrown: 0, evalLua, step, plane: (name) => planes.get(name) ?? null };
  let units = 9000;

  const points = (lua) => [...lua.matchAll(/\{(-?[\d.]+),(-?[\d.]+),(-?\d+),([\d.]+)\}/g)].map(m => ({ lat: Number(m[1]), lon: Number(m[2]), altM: Number(m[3]), kt: Number(m[4]) / MS_PER_KT }));

  /** src/ground/hook.js's: with `needsHook` DCS leaves one that has started where it is until it is told. */
  function letTaxi(id, shipId, onAnswer) {
    const p = [...planes.values()].find(x => x.unit + OBJECT_IDS === id);
    asked.push({ what: 'taxi', name: p?.name, lua: null });
    const isTold = shipId === SHIP_OBJECT && p?.phase === 'STARTING';
    onAnswer({ status: isTold ? 6 : 9, isTold });
    if (isTold) Object.assign(p, { phase: 'TAXI', sec: 0 });
  }

  /** Case II and III: one told to land goes to a marshal of its own, unless its approach is set. */
  function askCase(shipId, onAnswer) { onAnswer(shipId === SHIP_OBJECT ? f.recoveryCase : null); }
  function setApproach({ id, shipId, angels, nm }, onAnswer) {
    const p = [...planes.values()].find(x => x.unit + OBJECT_IDS === id);
    asked.push({ what: 'approach', name: p?.name, lua: null, angels, nm });
    const isSet = shipId === SHIP_OBJECT && p?.phase === 'HOME';
    if (isSet) p.sec = homeSec - 60; // measured: some four minutes to the deck
    onAnswer(isSet);
  }

  /** It is held on the line to the wires. */
  function holdFinal(order, onAnswer) {
    asked.push({ what: 'final', name: [...planes.values()].find(x => x.unit + OBJECT_IDS === order.id)?.name, lua: null, order });
    onAnswer(order.shipId === SHIP_OBJECT);
  }

  /** How many spots it is told not to be put on. */
  const held = (lua) => (lua.match(/local held=\{\} for i,x in ipairs\(\{(.*?)\}\) do/)?.[1].match(/\{/g) ?? []).length;

  const does = {
    spawn(name, lua) {
      if (planes.has(name)) return { ok: true, there: true };
      if (f.spots === 0) return { ok: false, why: 'NO_SPOT' };
      if (!f.appears) return { ok: true };
      planes.set(name, { name, unit: ++units, callsign: lua.match(/name="([A-Z][a-z]+\d\d)"/)[1], phase: 'DECK', sec: 0, held: held(lua), way: [], kt: 0, altM: 0, headingDeg: 0, fuelKg: FULL_KG, hose: new Set() });
      return { ok: true };
    },
    start(p) {
      if (p.phase === 'DECK') Object.assign(p, { phase: f.needsHook ? 'STARTING' : 'TAXI', sec: 0 });
      return { ok: true, id: p.unit + OBJECT_IDS, shipId: SHIP_OBJECT };
    },
    route(p, lua) { f.thrown += p.hose.size; Object.assign(p, { phase: 'AIR', way: points(lua), set: null }); },
    speed(p, lua) { p.set = Number(lua.match(/setSpeed\(([\d.]+),true\)/)[1]) / MS_PER_KT; },
    home(p) { f.thrown += p.hose.size; Object.assign(p, { phase: 'HOME', sec: 0, set: null }); return { ok: true, id: p.unit + OBJECT_IDS, shipId: SHIP_OBJECT }; },
  };

  function evalLua(lua) {
    const [, what, names] = lua.match(/^-- (?:tanker|traffic) (\w+) ([^\n]*)/) ?? [];
    if (!what) return null;
    asked.push({ what, name: names, lua });
    if (!f.answers) return new Promise(() => {});
    if (what === 'fuel') return { ok: true, fuel: Object.fromEntries(names.split(' ').filter(n => planes.has(n)).map(n => [n, planes.get(n).fuelKg])) };
    if (what === 'remove') { names.split(' ').forEach(n => planes.delete(n)); return { ok: true }; }
    if (what === 'spawn') return does.spawn(names, lua);
    const p = planes.get(names);
    if (!p) return { ok: false, why: 'NOT_THERE' };
    return does[what](p, lua) ?? { ok: true };
  }

  function fly(p, to, kt) {
    const by = to ? norm(bearingDeg(p.lat, p.lon, to.lat, to.lon) - p.courseDeg + 180) - 180 : 0;
    p.courseDeg = norm(p.courseDeg + Math.max(-2.6, Math.min(2.6, by)));
    p.kt = overGround(headingFor(p.courseDeg, kt, wind), kt, wind).kt;
    p.headingDeg = p.courseDeg;
    [p.lat, p.lon] = projectPos(p.lat, p.lon, p.courseDeg, p.kt * NM / 3600);
  }

  function step() {
    const ship = her();
    for (const p of planes.values()) {
      p.sec++;
      if (['DECK', 'STARTING', 'TAXI'].includes(p.phase)) Object.assign(p, onDeck(ship, p.held), { headingDeg: ship.headingDeg });
      if (p.phase === 'TAXI' && p.sec > 120) Object.assign(p, onDeck(ship, p.held), { phase: 'AIR', courseDeg: ship.headingDeg, way: [] });
      if (p.phase === 'AIR') {
        const off = (q) => Math.abs(norm(bearingDeg(p.lat, p.lon, q.lat, q.lon) - p.courseDeg + 180) - 180);
        while (p.way.length && (haversineM(p.lat, p.lon, p.way[0].lat, p.way[0].lon) < 300 || (haversineM(p.lat, p.lon, p.way[0].lat, p.way[0].lon) < 2800 && off(p.way[0]) > 90))) p.way.shift();
        fly(p, p.way[0] ?? null, p.set ?? p.way[0]?.kt ?? 240);
        p.altM += Math.max(-10, Math.min(12, (p.way[0]?.altM ?? 762) - p.altM));
      }
      if (p.phase === 'HOME') {
        if (p.sec < homeSec) fly(p, null, 250);
        else { const nm = 6 - (p.sec - homeSec) * (135 - ship.kt) / 3600; Object.assign(p, onFinal(ship, Math.max(0, nm)), nm > 0 ? {} : { phase: 'LANDED', sec: 0 }); }
      }
      if (p.phase === 'LANDED') Object.assign(p, p.sec < 15 ? { ...onFinal(ship, 0), kt: ship.kt, climbMs: 0 } : onDeck(ship, 0), { headingDeg: ship.headingDeg });
      if (p.phase !== 'DECK' && p.phase !== 'LANDED') p.fuelKg = Math.max(0, p.fuelKg - (3360 / 3600 + p.hose.size * 50) / LB);
    }
  }
  return f;
}

module.exports = { createFakeTankers, LB };
