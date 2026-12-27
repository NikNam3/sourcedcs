'use strict';

// One ship's sea: where she may be, and from each place how far it is clear ahead of her and astern (design §5, "Limits: the
// airspace itself, no box"). Pure; made once for an area and asked thousands of times by a plan, so it is a grid of cells of 1 NM.
//   Area { outlines, holes, southLat, middle }   `outlines` hold her, `holes` are cut out: the SOT's geometry records as they
//        are (airspace/geometry/containment.js). `southLat`: a border for the ship alone, or null; what is behind and ahead of her
//        may reach beyond it. `middle` { lat, lon }: where she goes with nothing to do
// A cell is her sea only when all of it is: every corner in the area and the coast SHIP.coastNm from its farthest place. An
// unknown coast is no sea. Clear ahead and astern asks for the area without land in it.

const { insideOutline, boxOf } = require('../airspace/geometry/containment.js');
const { planeAt } = require('./plane.js');
const { RAD } = require('./track.js');
const { SHIP } = require('./tuning.js');

const HALF = 0.5;
const HALF_ACROSS = Math.SQRT2 / 2;
const FARTHEST_NM = 120;    // nothing looks further than a ray counts
const COURSE_STEP = 5;      // degrees between the courses that rays are kept for
const SPOT_EVERY = 3;       // cells between two places where a leg may start

/** The box of all outlines on the plane, in whole NM. */
function boxOn(plane, outlines) {
  const corners = outlines.map(boxOf).filter(Boolean)
    .flatMap(b => [plane.toXY({ lat: b.south, lon: b.west }), plane.toXY({ lat: b.north, lon: b.east })]);
  if (!corners.length) return null;
  const [xs, ys] = [corners.map(p => p.x), corners.map(p => p.y)];
  return { x0: Math.floor(Math.min(...xs)), x1: Math.ceil(Math.max(...xs)), y0: Math.floor(Math.min(...ys)), y1: Math.ceil(Math.max(...ys)) };
}

/**
 * @param {{ area: Area, coastNm(lat, lon): number|null }} q `coastNm` sea.js's
 * @returns {Chart|null} null when no place is known to be her sea
 */
function createSeaChart({ area, coastNm }) {
  const plane = planeAt(area.middle);
  const box = boxOn(plane, area.outlines);
  if (!box) return null;
  const { x0, y0 } = box;
  const [width, height] = [box.x1 - x0 + 1, box.y1 - y0 + 1];

  const isInArea = (x, y) => {
    const { lat, lon } = plane.toLatLon({ x, y });
    return area.outlines.some(o => insideOutline(o, [lat, lon]) === true) && !area.holes.some(o => insideOutline(o, [lat, lon]) === true);
  };
  const free = new Uint8Array(width * height); // the area without land
  const sea = new Uint8Array(width * height);  // where the ship may be
  const spots = [];
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      const [x, y] = [x0 + i, y0 + j];
      if (!isInArea(x, y)) continue;
      const at = plane.toLatLon({ x, y });
      const coast = coastNm(at.lat, at.lon);
      if (coast === 0) continue;
      const cell = j * width + i;
      free[cell] = 1;
      if (coast === null || coast < SHIP.coastNm + HALF_ACROSS) continue;
      if (area.southLat !== null && plane.toLatLon({ x, y: y - HALF }).lat < area.southLat) continue;
      if (![[-1, -1], [-1, 1], [1, -1], [1, 1]].every(([a, b]) => isInArea(x + a * HALF, y + b * HALF))) continue;
      sea[cell] = 1;
      if (i % SPOT_EVERY === 0 && j % SPOT_EVERY === 0) spots.push(Object.freeze({ x, y }));
    }
  }
  if (!sea.includes(1)) return null;

  const cellAt = (x, y) => {
    const [i, j] = [Math.round(x) - x0, Math.round(y) - y0];
    return i < 0 || j < 0 || i >= width || j >= height ? -1 : j * width + i;
  };
  const isSea = (p) => { const c = cellAt(p.x, p.y); return c >= 0 && sea[c] === 1; };

  /** Open water anywhere, also outside her area. An unknown coast is none. */
  const isWater = (p) => { const { lat, lon } = plane.toLatLon(p), coast = coastNm(lat, lon); return coast === null || coast >= SHIP.waterNm; };

  const rays = new Map(); // by course: per cell, the NM that are clear, -1 not looked at yet
  function rayNm(p, courseDeg) {
    const start = cellAt(p.x, p.y);
    if (start < 0) return 0;
    const course = Math.round(courseDeg / COURSE_STEP) * COURSE_STEP % 360;
    if (!rays.has(course)) rays.set(course, new Int8Array(width * height).fill(-1));
    const known = rays.get(course);
    if (known[start] < 0) {
      const [dx, dy] = [Math.sin(course * RAD), Math.cos(course * RAD)];
      const [x, y] = [Math.round(p.x), Math.round(p.y)];
      let nm = 0;
      for (; nm < FARTHEST_NM; nm++) { const c = cellAt(x + (nm + 1) * dx, y + (nm + 1) * dy); if (c < 0 || !free[c]) break; }
      known[start] = nm;
    }
    return known[start];
  }

  const aheadNm = (p, courseDeg) => rayNm(p, courseDeg);
  /** Along the final bearing's other end, where the stack stands, a little to both sides. */
  const asternNm = (p, courseDeg, deckDeg) => {
    const back = courseDeg - deckDeg + 180;
    return Math.min(rayNm(p, back - SHIP.sternFanDeg + 360), rayNm(p, back + SHIP.sternFanDeg + 360));
  };
  return Object.freeze({ middle: Object.freeze({ ...area.middle }), plane, spots: Object.freeze(spots), isSea, isWater, aheadNm, asternNm });
}

module.exports = { createSeaChart };
