'use strict';

/* The DCS side of the ground traffic (tools/dcs-ground/) as crc-sync sees it, over the aircraft of fake-dcs-aircraft.js: takes the questions of
 * src/ground/hook.js and drives along the way it was given at 8 m/s, slowing down for where it may go. One on its way to a runway with nothing to stop it takes off.
 * `isUp` false: nobody answers. */

const { bearingDeg, haversineM, projectPos } = require('../../src/geo.js');

const TAXI_M_S = 8;
const SLOWS_M_S2 = 0.9;
const OBJECT_IDS = 500_000;
const FLIES_M_S = 80;

const along = (points) => points.reduce((sum, [lat, lon], i) => sum + (i ? haversineM(...points[i - 1], lat, lon) : 0), 0);

function pointAt(points, m) {
  let left = m;
  for (let i = 1; i < points.length; i += 1) {
    const leg = haversineM(...points[i - 1], ...points[i]);
    if (left <= leg || i === points.length - 1) return { at: projectPos(...points[i - 1], bearingDeg(...points[i - 1], ...points[i]), left), deg: bearingDeg(...points[i - 1], ...points[i]) };
    left -= leg;
  }
  return null;
}

/** @param {Map<string, object>} aircraft fake-dcs-aircraft.js's */
function createFakeGroundHook(aircraft) {
  const orders = new Map(); // object id -> { way, stopM, tower, alongM }
  const ways = new Map();
  const isOther = (o) => o.way?.to === 'RUNWAY' && hook.takesOffAt !== null && haversineM(...o.way.points.at(-1), hook.takesOffAt.lat, hook.takesOffAt.lon) > 300;
  const isMoved = (a) => orders.has(a.id + OBJECT_IDS) && !a.isOff;

  function call(q) {
    if (q.do === 'hello') return { ok: true, version: 4, mission: 1 };
    if (q.do === 'forget') {
      for (const id of q.ids) {
        const a = [...aircraft.values()].find(x => x.id + OBJECT_IDS === id);
        if (a && orders.get(id)?.way?.to === 'SPOT') aircraft.set(a.group, { ...a, isParked: true, isStarted: false }); // DCS shuts it down in its place
        orders.delete(id);
      }
    }
    if (q.do === 'drive') {
      for (const { id, ...order } of q.orders) {
        if (order.way?.points) ways.set(order.way.key, order.way);
        const had = orders.get(id);
        orders.set(id, { ...order, way: order.way ? ways.get(order.way.key) : had?.way ?? null, alongM: had?.way?.key === order.way?.key ? had?.alongM ?? 0 : 0 });
      }
    }
    if (q.do !== 'look') return { ok: true };
    const there = new Map([...aircraft.values()].map(a => [a.id + OBJECT_IDS, a]));
    return { ok: true, mission: 1, aircraft: [...orders].filter(([id]) => there.has(id)).map(([id, o]) => ({ id, key: o.way?.key, alongM: o.alongM, offM: 0, kt: (there.get(id).groundSpeed ?? 0) / 0.514444, isSet: !isOther(o), ...(isOther(o) ? { why: 'OTHER_END' } : {}), status: 9 })) };
  }

  const hook = {
    isUp: true, orders,
    /** The one runway end DCS takes off from, null: any. */
    takesOffAt: null,
    objectIdOf: (a) => a.id + OBJECT_IDS,
    evalHook(lua) {
      if (!hook.isUp) return { ok: false, why: 'no SourceGround hook' };
      return JSON.parse(JSON.stringify(call(JSON.parse(JSON.parse(/call\((".*")\)$/.exec(lua)[1])))));
    },
    isMoved,
    /** `dtS` pass for one that is moved. */
    moved(a, dtS) {
      const o = orders.get(a.id + OBJECT_IDS);
      if (!o.way || !a.isStarted) return { ...a, speed: 0, groundSpeed: undefined, course: undefined };
      const length = along(o.way.points);
      const pace = Math.min(TAXI_M_S, Math.sqrt(2 * SLOWS_M_S2 * Math.max(0, (o.stopM ?? Infinity) - o.alongM)));
      const left = (o.stopM ?? length) - o.alongM;
      const to = left < 0.5 ? o.alongM : Math.min(length, o.stopM ?? length, o.alongM + Math.max(0.5, pace) * dtS);
      const went = Math.max(0, to - o.alongM);
      o.alongM = Math.max(o.alongM, to);
      if (o.way.to === 'RUNWAY' && o.alongM >= length - 1 && o.stopM == null) {
        const { deg } = pointAt(o.way.points, length);
        orders.delete(a.id + OBJECT_IDS);
        return { ...a, landing: null, isOff: true, isParked: false, course: deg, heading: deg, speed: FLIES_M_S, groundSpeed: FLIES_M_S, way: a.way };
      }
      const { at: [lat, lon], deg } = pointAt(o.way.points, o.alongM);
      const speed = went / dtS;
      return { ...a, lat, lon, heading: deg, course: speed ? deg : undefined, speed, groundSpeed: speed || undefined };
    },
  };
  return hook;
}

module.exports = { createFakeGroundHook };
