'use strict';

/* DCS as the traffic sees it (src/traffic/dcs-lua.js): takes the Lua that makes, steers and removes an aircraft, and flies the
 * points it was given, simply: straight at the next one, a turn of 3 degrees a second, up and down at 2,000 ft a minute, 1 m/s faster or slower a second, in one wind.
 * No Lua runs: the first line names what is asked for and the points are read from the text.
 * Told to land it goes to the runway, touches down, rolls out along it, turns off and stands. Landing it does not listen: a new way
 * counts only once it was sent elsewhere (`break`), and then not at the first word.
 * One in a parking place (`park`) stands there until `start`; on the ground it is moved by fake-ground-hook.js once that has an order for it.
 * Used by the unit tests and by crc-desktop's e2e/helpers/fake-dcs.js. */

const { bearingDeg, haversineM, projectPos } = require('../../src/geo.js');
const { createFakeGroundHook } = require('./fake-ground-hook.js');
const { STILL, headingFor, overGround } = require('../../src/wind.js');

const M_PER_FT = 0.3048;
const GROUND_M = 100 * M_PER_FT; // the invented field's elevation
const MS_PER_KT = 0.514444;
const CLIMB_M_S = 2000 / 60 * M_PER_FT;
const norm = (deg) => ((deg % 360) + 360) % 360;

const pointsOf = (lua) => [...lua.matchAll(/\{lat=([\d.-]+),lon=([\d.-]+),alt=([\d.-]+),speed=([\d.-]+)\}/g)]
  .map(([, lat, lon, alt, speed]) => ({ lat: Number(lat), lon: Number(lon), alt: Number(alt), speed: Number(speed) }));

/** Where a landing leads: the runway's threshold, at the height of the invented field. */
const placeOf = (lua) => { const [, lat, lon] = /fieldAt\(\{lat=([\d.-]+),lon=([\d.-]+)\}\)/.exec(lua); return { lat: Number(lat), lon: Number(lon), alt: GROUND_M, speed: 70 }; };

/** @param {{ landAt?: { lat, lon }|((runway) => { lat, lon }), firstId?: number, wind?: { eastKt, northKt } }} [d] @returns {{ evalLua, step, kill, aircraft, asked }} `asked` every order, `[what, names]` */
function createFakeAircraft({ landAt = null, firstId = 9000, wind = STILL, spotAt = () => null, places = [] } = {}) {
  const aircraft = new Map(); // group name -> what flies
  const hook = createFakeGroundHook(aircraft);
  const asked = [];
  let nextId = firstId;

  /** What the Lua answers, null for Lua that is not the traffic's. */
  function evalLua(lua) {
    const [, what, names] = /^-- traffic (spawn|route|remove|land|break|park|start|id|places|clear) (.*)/.exec(lua) ?? [];
    if (!what) return null;
    asked.push([what, names]);
    if (what === 'places') return { ok: true, places: fake.places, statics: fake.statics };
    if (what === 'clear') { fake.statics = fake.statics.filter(([, , , , name]) => !lua.includes(`"${name}"`)); return { ok: true }; }
    const way = pointsOf(lua);
    if (what === 'remove') for (const name of names.split(' ')) aircraft.delete(name);
    if (what === 'route') {
      if (!aircraft.has(names)) return { ok: false, why: 'not there' };
      const a = aircraft.get(names);
      if (a.landing && a.deaf > 0) a.deaf -= 1; else Object.assign(a, { way, landing: null });
    }
    if (what === 'land' || what === 'break') {
      const a = aircraft.get(names);
      if (!a) return { ok: false, why: 'not there' };
      if (what === 'land' && fake.isFieldTaken) { // it says yes and flies a circle
        const [lat, lon] = projectPos(a.lat, a.lon, a.course + 60, 60_000);
        Object.assign(a, { landing: { course: a.course, leg: 'AWAY' }, deaf: Infinity, way: [{ lat, lon, alt: 900, speed: 115 }] });
      } else if (what === 'land') Object.assign(a, { landing: { course: a.course, leg: 'DOWN' }, deaf: Infinity, way: [{ ...placeOf(lua), ...(typeof landAt === 'function' ? landAt(placeOf(lua)) : landAt) }] });
      else if (a.landing) Object.assign(a, { deaf: 1 });
    }
    if (what === 'park' && !aircraft.has(names)) {
      const asked = Number(/Term_Index==(\d+)/.exec(lua)[1]);
      const at = spotAt(fake.putsInto[asked] ?? asked);
      if (!at) return { ok: false, why: 'no such parking place' };
      aircraft.set(names, { id: nextId++, name: `${names}-1`, group: names, type: /type="([^"]+)",skill/.exec(lua)[1], ...at, alt: GROUND_M, speed: 0, way, heading: 0, isParked: true, isStarted: false });
    }
    if (what === 'start') { if (!aircraft.has(names)) return { ok: false, why: 'not there' }; aircraft.get(names).isStarted = true; }
    if (what === 'id') return aircraft.has(names) ? { ok: true, id: hook.objectIdOf(aircraft.get(names)) } : { ok: false, why: 'not there' };
    if (what === 'spawn' && !aircraft.has(names)) {
      const [start, ...rest] = way;
      const nose = norm(Number(/h=".*?",([\d.-]+)/.exec(lua)[1]) * 180 / Math.PI);
      aircraft.set(names, { id: nextId++, name: `${names}-1`, group: names, type: /type="([^"]+)",skill/.exec(lua)[1], ...start, way: rest, course: nose, heading: nose });
    }
    return { ok: true };
  }

  /** On the ground: rolls out, turns off to the right, stands 300 m beside the runway. */
  function rolled(a, dtS) {
    const { landing } = a;
    const speed = landing.leg === 'STAND' ? 0 : Math.max(landing.leg === 'ROLL' ? 0 : 8, a.speed - 2 * dtS);
    const leg = landing.leg === 'ROLL' && speed < 10 ? 'OFF' : landing.leg === 'OFF' && landing.offM > 300 ? 'STAND' : landing.leg;
    const course = leg === 'OFF' ? norm(landing.course + 90) : landing.course;
    const [lat, lon] = projectPos(a.lat, a.lon, course, speed * dtS);
    const still = speed === 0; // a zero is not on the wire: DCS-gRPC then names no speed and no course
    return { ...a, lat, lon, course: still ? undefined : course, heading: course, speed, groundSpeed: still ? undefined : speed, landing: { ...landing, leg, offM: (landing.offM ?? 0) + (leg === 'OFF' ? speed * dtS : 0) } };
  }

  function flown(a, dtS) {
    if (hook.isMoved(a)) return hook.moved({ isStarted: true, ...a }, dtS);
    if (a.isParked) return { ...a, groundSpeed: undefined, course: undefined };
    if (a.landing && !['DOWN', 'AWAY'].includes(a.landing.leg)) return rolled(a, dtS);
    if (a.landing?.leg === 'DOWN' && haversineM(a.lat, a.lon, a.way[0].lat, a.way[0].lon) < Math.max(150, a.speed * dtS)) return { ...a, alt: a.way[0].alt, landing: { ...a.landing, leg: 'ROLL' } };
    while (a.way.length > 1 && haversineM(a.lat, a.lon, a.way[0].lat, a.way[0].lon) < Math.max(1500, a.speed * dtS)) a.way.shift();
    const to = a.way[0] ?? a;
    const off = a.way.length ? norm(bearingDeg(a.lat, a.lon, to.lat, to.lon) - a.course + 180) - 180 : 0;
    const course = norm(a.course + Math.max(-3 * dtS, Math.min(3 * dtS, off)));
    const speed = a.speed + Math.max(-dtS, Math.min(dtS, to.speed - a.speed));
    const heading = headingFor(course, speed / MS_PER_KT, wind);
    const groundSpeed = overGround(heading, speed / MS_PER_KT, wind).kt * MS_PER_KT;
    const [lat, lon] = projectPos(a.lat, a.lon, course, groundSpeed * dtS);
    if (a.landing?.leg === 'DOWN') { // down on the straight line to the runway
      const left = haversineM(a.lat, a.lon, to.lat, to.lon);
      return { ...a, lat, lon, course, heading, groundSpeed, speed, alt: to.alt + (a.alt - to.alt) * Math.max(0, 1 - groundSpeed * dtS / left) };
    }
    const alt = a.alt + Math.max(-CLIMB_M_S * dtS, Math.min(CLIMB_M_S * dtS, to.alt - a.alt));
    return { ...a, lat, lon, alt, course, heading, groundSpeed, speed };
  }

  const fake = {
    /** DCS says yes to a landing and flies a wide circle instead. */
    isFieldTaken: false,
    /** The mission's static objects, [lat, lon, spanM, isAircraft, name]. */
    statics: [],
    /** Places it does not give: asked for one, it puts the aircraft into the other. */
    putsInto: {},
    /** Its parking places, [Term_Index, lat, lon] and false for one that is taken. */
    places,
    evalLua, aircraft, asked, hook,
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
  return fake;
}

module.exports = { createFakeAircraft };
