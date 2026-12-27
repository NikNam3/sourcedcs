'use strict';

/* DCS as the steering sees it (src/flight-runtime/ships/steering/dcs-ship-lua.js): takes the Lua that gives ships a new way, and sails
 * them as DCS does (measured, design §5a): toward the next place of the way at the speed that stands there, with her own turning circle,
 * a little faster or slower each second, on to the next place once she is past one. Without a place left she stops.
 * No Lua runs: the names and the places are read from the text. */

const { bearingDeg, haversineM, projectPos } = require('../../src/geo.js');

const MS_PER_KT = 0.514444;
const RADIUS_M = 0.3 * 1852;
const MS_PER_S = 27 * MS_PER_KT / 60;
const norm = (deg) => ((deg % 360) + 360) % 360;

/** @returns {{ add, evalLua, step, ships, asked }} `asked` the names of every order */
function createFakeShips() {
  const ships = new Map(); // unit name -> what sails: { name, lat, lon, headingDeg, kt, way, groupSize }
  const asked = [];

  function evalLua(lua) {
    if (!lua.startsWith('-- ships route')) return null;
    const left = [];
    const names = [];
    const isGroupLooked = lua.includes('elseif g:getSize()~=1 then left[#left+1]={name=s[1],why="IN_A_GROUP"} else'); // without it DCS moves the whole group
    for (const [, name, points] of lua.matchAll(/\{"([^"]*)",\{((?:\{[\d.,-]+\},?)+)\}\}/g)) {
      names.push(name);
      const s = ships.get(name);
      if (!s) left.push({ name, why: 'NOT_THERE' });
      else if (isGroupLooked && s.groupSize !== 1) left.push({ name, why: 'IN_A_GROUP' });
      else s.way = [...points.matchAll(/\{([\d.-]+),([\d.-]+),([\d.-]+)\}/g)].map(([, lat, lon, ms]) => ({ lat: Number(lat), lon: Number(lon), kt: Number(ms) / MS_PER_KT }));
    }
    asked.push(names);
    return { ok: true, left };
  }

  function sail(s) {
    const offOf = (p) => norm(bearingDeg(s.lat, s.lon, p.lat, p.lon) - s.headingDeg + 180) - 180;
    const isPast = (p) => { const m = haversineM(s.lat, s.lon, p.lat, p.lon); return m < 40 || (m < RADIUS_M && Math.abs(offOf(p)) > 90); };
    while (s.way.length && isPast(s.way[0])) s.way.shift();
    const to = s.way[0] ?? null;
    const [want, ms] = [to ? to.kt * MS_PER_KT : 0, s.kt * MS_PER_KT];
    const now = ms + Math.max(-MS_PER_S, Math.min(MS_PER_S, want - ms));
    const most = now / RADIUS_M * 180 / Math.PI;
    s.kt = now / MS_PER_KT;
    if (to) s.headingDeg = norm(s.headingDeg + Math.max(-most, Math.min(most, offOf(to))));
    [s.lat, s.lon] = projectPos(s.lat, s.lon, s.headingDeg, now);
  }

  return {
    ships, asked, evalLua,
    add: (name, at, groupSize = 1) => ships.set(name, { name, lat: at.lat, lon: at.lon, headingDeg: at.headingDeg, kt: at.kt, way: [], groupSize }),
    step: () => { for (const s of ships.values()) sail(s); },
  };
}

module.exports = { createFakeShips };
