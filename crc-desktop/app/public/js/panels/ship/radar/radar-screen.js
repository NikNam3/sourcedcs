'use strict';

// One radar screen: its canvas with the received picture, its settings, what is measured on it. The panel draws the lines over it.
//   createRadarScreen(spec, redraw)
//     spec { scales, size, inset, isRound, look, wake, start: { scale, … }, contactsOf(look) }
//     set                   { scale (its number in `scales`), gain, sea, vector, trail, mark: { deg, nm }|null, cursor, pick, middle: [x, y] }
//     show({ look, svg, canvas })    before every drawing: notes the contacts, wires the page's elements the first time
//     geo()                 { range, perNm, ship: [x, y], at(way) → [x, y], wayAt(point), isInside(point, margin?) }
//     press(a)              `in`, `out`, a contact picked; true when it was one of these · turnTo(name, list)  the next of a list
//     contacts, seen, tracks     drawn from: seen by contact id

import { heightInGrid, terrainGrid } from '../../../terrain-grid.js';
import { attachGestures, nextOf } from './controls.js';
import { placeAt, milesOf, bearingOf } from './sea-plane.js';
import { createSweepPicture } from './sweep-picture.js';
import { createWake } from './wake.js';

const RENEW_MS = 120, SHIP_PX = 12;

export function createRadarScreen({ scales, size, inset, isRound, look: colours, wake: keeps, start, contactsOf }, redraw) {
  const set = { gain: 50, sea: 45, mark: null, cursor: null, pick: null, middle: [0, 0], ...start };
  const wake = createWake(keeps), half = size / 2 - inset;
  let now = null, contacts = [], picture = null, wired = null, due = null;

  const geo = () => {
    const range = scales[set.scale], perNm = half / range, ship = set.middle.map(v => size / 2 + v * half);
    return { range, perNm, ship, at: ({ dx, dy }) => [ship[0] + dx * perNm, ship[1] - dy * perNm], wayAt: ([x, y]) => ({ dx: (x - ship[0]) / perNm, dy: (ship[1] - y) / perNm }),
      isInside: ([x, y], margin = 0) => (isRound ? Math.hypot(x - size / 2, y - size / 2) : Math.max(Math.abs(x - size / 2), Math.abs(y - size / 2))) < half - margin };
  };
  const renewSoon = () => { due ??= setTimeout(() => { due = null; picture?.renew(); redraw(); }, RENEW_MS); };

  function scene() {
    const { at, wind } = now.picture;
    const grid = terrainGrid();
    return { now: now.now, at, halfNm: scales[set.scale], middle: set.middle, gain: set.gain, sea: set.sea, trailMin: set.trail, wind: { fromDeg: wind?.fromDeg ?? 0, kt: wind?.kt ?? 0 }, contacts, wake,
      heightAt: grid && at ? (dx, dy) => { const p = placeAt(at, { dx, dy }); return heightInGrid(grid, p.lat, p.lon); } : null };
  }
  function zoom(step) {
    const next = Math.max(0, Math.min(scales.length - 1, set.scale + step));
    if (next === set.scale) return;
    set.scale = next;
    picture?.renew();
    redraw();
  }
  function measure(p) {
    const g = geo(), way = g.wayAt(p);
    if (!g.isInside(p)) return;
    set.mark = Math.hypot(p[0] - g.ship[0], p[1] - g.ship[1]) < SHIP_PX ? null : { deg: bearingOf(way), nm: milesOf(way) };
    redraw();
  }
  return {
    set, geo, zoom,
    show({ look, svg, canvas }) {
      now = look;
      contacts = contactsOf(look);
      if (look.picture.at) wake.note(look.now, look.picture.at, contacts);
      if (wired === svg) { picture.wake(); return; }
      wired = svg;
      picture = createSweepPicture(canvas, scene, { ...colours, isRound }, redraw);
      attachGestures(svg, size, { zoom, press: measure, hover: (p) => { set.cursor = p && geo().isInside(p) ? p : null; redraw(); }, pull: (name, value) => { set[name] = value; renewSoon(); redraw(); } });
    },
    press(a, v) {
      if (a === 'in' || a === 'out') zoom(a === 'in' ? -1 : 1);
      else if (a === 'contact') { set.pick = v; redraw(); }
      else return false;
      return true;
    },
    turnTo(name, list) { set[name] = nextOf(list, set[name]); if (name === 'trail') picture?.renew(); redraw(); },
    renew: () => picture?.renew(),
    get contacts() { return contacts; },
    get seen() { return picture?.seen ?? new Map(); },
    tracks: () => wake.tracksOf(now.now),
    stop: () => clearTimeout(due),
  };
}
