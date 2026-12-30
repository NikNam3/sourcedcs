'use strict';

/* DCS as the rescue helicopter's pilot sees it (src/flight-runtime/ships/rescue/dcs-rescue-lua.js): takes its Lua, puts it on the lowest helicopter spot nothing shuts, and
 * flies it straight from place to place at the airspeed asked for. It leaves by itself after `leaveSec`; sent home it flies to the ship and stands at her landing point.
 * No Lua runs: names and numbers are read from the text. */

const { bearingDeg, haversineM, projectPos } = require('../../src/geo.js');
const { overGround, headingFor } = require('../../src/wind.js');

const MS_PER_KT = 0.514444;
const NM = 1852;
const FULL_KG = 1100;
const LANDS_AT = [-104, -33];

/** @param {{ her: () => object, wind, spots: { [no]: [f, r] }, onDeck: (ship, f, r) => Place }} d */
function createFakeRescue({ her, wind, spots, onDeck, isTaken = () => false }) { // isTaken(f, r): a cold jet stands so near that DCS passes the spot over
  const f = { it: null, asked: [], shut: [], obeys: true, leaves: true, appears: true, leaveSec: 60, burnKgSec: 0.15, evalLua, step };
  let sec = 0;
  let units = 9500;

  const does = {
    shut(name, lua) {
      const all = [...lua.matchAll(/\{"[^"]*-SHUT(\d)",/g)].map(m => m[1]);
      f.shut = all.map(no => ({ no, until: sec + 20 }));
      return { ok: true };
    },
    spawn(name, lua) {
      if (f.it) return { ok: true, there: true };
      const needs = [...lua.matchAll(/-SHUT(\d)"/g)].map(m => m[1]);
      if (needs.some(no => !f.shut.some(s => s.no === no))) return { ok: false, why: 'SPOT_OPEN' };
      if (!f.appears) return { ok: true };
      const no = Object.keys(spots).find(n => !f.obeys || (!f.shut.some(s => s.no === n) && !isTaken(...spots[n])));
      f.it = { name, unit: ++units, phase: 'DECK', at: spots[no], sec: 0, way: [], altM: 0, kt: 0, courseDeg: 0, headingDeg: 0, fuelKg: FULL_KG };
      return { ok: true };
    },
    route(name, lua) {
      f.it.way = [...lua.matchAll(/\{(-?[\d.]+),(-?[\d.]+),(-?\d+),([\d.]+)\}/g)].map(m => ({ lat: Number(m[1]), lon: Number(m[2]), altM: Number(m[3]), kt: Number(m[4]) / MS_PER_KT }));
      f.it.phase = 'AIR';
      return { ok: true };
    },
    home() { f.it.phase = 'HOME'; return { ok: true }; },
    fuel: (name) => ({ ok: true, fuel: { [name]: f.it.fuelKg } }),
  };

  function evalLua(lua) {
    const [, what, name] = lua.match(/^-- (?:rescue|traffic) (\w+) ([^\n]*)/) ?? [];
    if (!what) return null;
    f.asked.push(what);
    if (what === 'remove') { f.it = null; return { ok: true }; }
    if (!f.it && !['shut', 'spawn'].includes(what)) return { ok: false, why: 'NOT_THERE' };
    return does[what](name, lua);
  }

  function fly(p, to) {
    if (to) p.courseDeg = bearingDeg(p.lat, p.lon, to.lat, to.lon);
    p.headingDeg = p.courseDeg;
    p.kt = overGround(headingFor(p.courseDeg, to?.kt ?? 80, wind), to?.kt ?? 80, wind).kt;
    [p.lat, p.lon] = projectPos(p.lat, p.lon, p.courseDeg, p.kt * NM / 3600);
    p.altM = 91;
  }

  function step() {
    const [ship, p] = [her(), f.it];
    sec++;
    f.shut = f.shut.filter(s => s.until > sec);
    if (!p) return;
    p.sec++;
    if (p.phase === 'DECK' || p.phase === 'LANDED') Object.assign(p, onDeck(ship, ...p.at), { headingDeg: ship.headingDeg });
    if (p.phase === 'DECK' && f.leaves && p.sec > f.leaveSec) Object.assign(p, { phase: 'AIR', courseDeg: ship.headingDeg - 115 });
    if (p.phase === 'AIR') {
      while (p.way.length && haversineM(p.lat, p.lon, p.way[0].lat, p.way[0].lon) < 60) p.way.shift();
      fly(p, p.way[0] ?? null);
    }
    if (p.phase === 'HOME') {
      fly(p, { ...ship, kt: 80 });
      if (haversineM(p.lat, p.lon, ship.lat, ship.lon) < 100) Object.assign(p, { phase: 'LANDED', at: LANDS_AT }, onDeck(ship, ...LANDS_AT));
    }
    if (p.phase === 'AIR' || p.phase === 'HOME') p.fuelKg -= f.burnKgSec;
  }
  return f;
}

module.exports = { createFakeRescue };
