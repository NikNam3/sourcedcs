'use strict';

/* DCS as the traffic sees it (src/traffic/dcs-lua.js): takes the Lua that makes, steers and removes an aircraft, and flies the
 * points it was given, simply: straight at the next one, a turn of 3 degrees a second, up and down at 2,000 ft a minute, 1 m/s faster or slower a second, in one wind.
 * No Lua runs: the first line names what is asked for and the points are read from the text.
 * Used by the unit tests and by crc-desktop's e2e/helpers/fake-dcs.js. */

const { bearingDeg, haversineM, projectPos } = require('../../src/geo.js');
const { STILL, headingFor, overGround } = require('../../src/wind.js');

const M_PER_FT = 0.3048;
const MS_PER_KT = 0.514444;
const CLIMB_M_S = 2000 / 60 * M_PER_FT;
const norm = (deg) => ((deg % 360) + 360) % 360;

const pointsOf = (lua) => [...lua.matchAll(/\{lat=([\d.-]+),lon=([\d.-]+),alt=([\d.-]+),speed=([\d.-]+)\}/g)]
  .map(([, lat, lon, alt, speed]) => ({ lat: Number(lat), lon: Number(lon), alt: Number(alt), speed: Number(speed) }));

/** @param {{ firstId?: number, wind?: { eastKt, northKt } }} [d] @returns {{ evalLua, step, kill, aircraft, asked }} `asked` every order, `[what, names]` */
function createFakeAircraft({ firstId = 9000, wind = STILL } = {}) {
  const aircraft = new Map(); // group name -> what flies
  const asked = [];
  let nextId = firstId;

  /** What the Lua answers, null for Lua that is not the traffic's. */
  function evalLua(lua) {
    const [, what, names] = /^-- traffic (spawn|route|remove) (.*)/.exec(lua) ?? [];
    if (!what) return null;
    asked.push([what, names]);
    const way = pointsOf(lua);
    if (what === 'remove') for (const name of names.split(' ')) aircraft.delete(name);
    if (what === 'route') {
      if (!aircraft.has(names)) return { ok: false, why: 'not there' };
      Object.assign(aircraft.get(names), { way });
    }
    if (what === 'spawn' && !aircraft.has(names)) {
      const [start, ...rest] = way;
      const nose = norm(Number(/h=".*?",([\d.-]+)/.exec(lua)[1]) * 180 / Math.PI);
      aircraft.set(names, { id: nextId++, name: `${names}-1`, group: names, type: /type="([^"]+)",skill/.exec(lua)[1], ...start, way: rest, course: nose, heading: nose });
    }
    return { ok: true };
  }

  function flown(a, dtS) {
    while (a.way.length > 1 && haversineM(a.lat, a.lon, a.way[0].lat, a.way[0].lon) < Math.max(1500, a.speed * dtS)) a.way.shift();
    const to = a.way[0] ?? a;
    const off = a.way.length ? norm(bearingDeg(a.lat, a.lon, to.lat, to.lon) - a.course + 180) - 180 : 0;
    const course = norm(a.course + Math.max(-3 * dtS, Math.min(3 * dtS, off)));
    const speed = a.speed + Math.max(-dtS, Math.min(dtS, to.speed - a.speed));
    const heading = headingFor(course, speed / MS_PER_KT, wind);
    const groundSpeed = overGround(heading, speed / MS_PER_KT, wind).kt * MS_PER_KT;
    const [lat, lon] = projectPos(a.lat, a.lon, course, groundSpeed * dtS);
    const alt = a.alt + Math.max(-CLIMB_M_S * dtS, Math.min(CLIMB_M_S * dtS, to.alt - a.alt));
    return { ...a, lat, lon, alt, course, heading, groundSpeed, speed };
  }

  return {
    evalLua, aircraft, asked,
    /** `dtS` pass. @returns {object[]} what flies then: { id, name, group, type, lat, lon, alt (m), course, heading,
     *   groundSpeed (m/s) } */
    step(dtS) {
      for (const [name, a] of aircraft) aircraft.set(name, flown(a, dtS));
      return [...aircraft.values()];
    },
    /** Shot down. @returns {number} its DCS unit id */
    kill(name) {
      const { id } = aircraft.get(name);
      aircraft.delete(name);
      return id;
    },
  };
}

module.exports = { createFakeAircraft };
