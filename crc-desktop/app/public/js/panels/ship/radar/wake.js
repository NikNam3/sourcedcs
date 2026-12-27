'use strict';

// Where the contacts of one screen were, in true motion: the trails of the radar, and course, speed and closest approach as its tracker works
// them out from what it saw. A new contact needs time, a turning one lags (Furuno FAR-21x7 manual 3.1, 3.5). Pure but for its memory.
//   createWake({ stepMin, keptMin, isStraight })     isStraight: a ship never seen before has steered straight, so that it has a trail at once
//     note(now, at, contacts)     `at` the ship's place, `now` mission time
//     pathOf(id)                  [{ at, dx, dy, rough }], from the first place noted; `own` is the ship
//     tracksOf(now) -> Map id -> { stage: NEW|TREND|STEADY, courseDeg?, kt?, cpa?: { nm, min } }

import { awayFrom, bearingOf, milesOf } from './sea-plane.js';

const MIN = 60_000;
const TREND_MIN = 20 / 24, STEADY_MIN = 60 / 24, WINDOW_MIN = 1.5; // 20 and 60 turns of the antenna
const LEAP_MIN = 5; // the mission's clock went back, or nobody looked for a while

const mean = (list, of) => list.reduce((sum, p) => sum + of(p), 0) / list.length;
/** Knots along one axis: the line through what was seen. */
function slope(list, of) {
  const t = mean(list, p => p.at), m = mean(list, of), down = list.reduce((s, p) => s + (p.at - t) ** 2, 0);
  return down ? list.reduce((s, p) => s + (p.at - t) * (of(p) - m), 0) / down * 60 * MIN : 0;
}
const velocityOf = (list) => ({ dx: slope(list, p => p.dx), dy: slope(list, p => p.dy) });

/** Both hold the course and the speed they have now. */
function closest(from, velocity, own) {
  const w = { dx: velocity.dx - own.dx, dy: velocity.dy - own.dy }, w2 = w.dx ** 2 + w.dy ** 2;
  const hours = w2 < 0.01 ? 0 : -(from.dx * w.dx + from.dy * w.dy) / w2;
  return { nm: Math.hypot(from.dx + w.dx * hours, from.dy + w.dy * hours), min: hours * 60 };
}

export function createWake({ stepMin, keptMin, isStraight }) {
  const past = new Map(), since = new Map();
  let origin = null, last = null;

  function start(now, c, here) {
    const v = c.courseDeg === null || !isStraight ? null : { dx: c.kt * Math.sin(c.courseDeg * Math.PI / 180) / 60, dy: c.kt * Math.cos(c.courseDeg * Math.PI / 180) / 60 };
    since.set(c.id, v ? -Infinity : now);
    return v ? Array.from({ length: Math.round(keptMin / stepMin) }, (_, i) => { const m = keptMin - i * stepMin; return { at: now - m * MIN, dx: here.dx - v.dx * m, dy: here.dy - v.dy * m, rough: Math.random() }; }) : [];
  }
  return {
    note(now, at, contacts) {
      if (last !== null && (now < last || now - last > LEAP_MIN * MIN)) { past.clear(); since.clear(); origin = null; }
      last = now;
      origin ??= { lat: at.lat, lon: at.lon };
      const own = awayFrom(origin, at), all = [{ id: 'own', dx: 0, dy: 0, courseDeg: at.courseDeg ?? at.headingDeg, kt: at.kt }, ...contacts], live = new Set(all.map(c => c.id));
      for (const id of past.keys()) if (!live.has(id)) { past.delete(id); since.delete(id); }
      for (const c of all) {
        const here = { dx: own.dx + c.dx, dy: own.dy + c.dy };
        if (!past.has(c.id)) past.set(c.id, start(now, c, here));
        const list = past.get(c.id);
        if (!list.length || now - list.at(-1).at >= stepMin * MIN) list.push({ at: now, ...here, rough: Math.random() });
        while (list.length && list[0].at < now - (keptMin + stepMin) * MIN) list.shift();
      }
    },
    pathOf: (id) => past.get(id) ?? [],
    ids: () => [...past.keys()],
    tracksOf(now) {
      const recent = (id) => past.get(id).filter(p => p.at >= Math.max(now - WINDOW_MIN * MIN, since.get(id))), own = past.has('own') ? velocityOf(recent('own')) : { dx: 0, dy: 0 }, here = past.get('own')?.at(-1);
      return new Map([...past.keys()].filter(id => id !== 'own').map((id) => {
        const age = (now - since.get(id)) / MIN, list = recent(id);
        if (age < TREND_MIN || list.length < 2) return [id, { stage: 'NEW' }];
        const v = velocityOf(list), p = list.at(-1);
        return [id, { stage: age < STEADY_MIN ? 'TREND' : 'STEADY', courseDeg: bearingOf(v), kt: milesOf(v), cpa: closest({ dx: p.dx - here.dx, dy: p.dy - here.dy }, v, own) }];
      }));
    },
  };
}
