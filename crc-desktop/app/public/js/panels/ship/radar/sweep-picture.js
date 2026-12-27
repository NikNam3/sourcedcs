'use strict';

// A radar's picture on a canvas, bearing after bearing as the antenna turns. It draws only while it can be seen, and stops when the canvas
// leaves the page.
//   createSweepPicture(canvas, scene, look, onShown?)     onShown: the first picture is there
//     scene() -> { now, at, halfNm, middle: [x, y], gain, sea, trailMin, wind, contacts, heightAt, wake }   `halfNm` from the middle of the picture
//                 to its edge; the ship stands at `middle`, -1 to 1 from it
//     look { rpm, beamDeg, landDb, isRound, echo(db) → [r, g, b], trail(0..255) → [r, g, b] }
//   -> { renew() the whole picture at once, wake() it turns again after its tab was in the background, seen: Map id -> { dx, dy } where the beam found it last }

import { createEchoes, floorOf, isSeen, reachable } from './echoes.js';
import { bearingOf, milesOf } from './sea-plane.js';

const SPOKES = 1440, PER_DEG = SPOKES / 360, RAD = Math.PI / 180, FRAME_MS = 60, MOST_DB = 40;
const rgb = ([r, g, b]) => (255 << 24 | b << 16 | g << 8 | r) >>> 0;

/** Which points of the picture lie on which bearing, and how far out: the ship stands at (cx, cy). */
function layoutOf(size, cx, cy, reach) {
  const first = new Int32Array(SPOKES + 1), spoke = new Int16Array(size * size).fill(-1), bin = new Int16Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - cx, dy = cy - y - 0.5, r = Math.hypot(dx, dy), i = y * size + x;
      if (r >= reach) continue;
      spoke[i] = Math.floor(bearingOf({ dx, dy }) * PER_DEG) % SPOKES;
      bin[i] = r;
      first[spoke[i] + 1]++;
    }
  }
  for (let a = 0; a < SPOKES; a++) first[a + 1] += first[a];
  const points = new Int32Array(first[SPOKES]), next = first.slice();
  for (let i = 0; i < spoke.length; i++) if (spoke[i] >= 0) points[next[spoke[i]]++] = i;
  return { first, points, bin };
}

export function createSweepPicture(canvas, scene, look, onShown = () => {}) {
  const size = canvas.width, half = size / 2, view = canvas.ownerDocument.defaultView;
  const ctx = canvas.getContext('2d'), image = ctx.createImageData(size, size), pixels = new Uint32Array(image.data.buffer);
  const back = Object.assign(canvas.ownerDocument.createElement('canvas'), { width: size, height: size }).getContext('2d', { willReadFrequently: true });
  const ECHO = Array.from({ length: MOST_DB + 1 }, (_, db) => rgb(look.echo(db))), TRAIL = Array.from({ length: 256 }, (_, v) => rgb(look.trail(v))), BLACK = rgb([0, 0, 0]);
  const seen = new Map();
  let spot = null, place = null, echoes = null, trail = null, at = 0, due = 0, last = 0, isShown = false, isTurning = false;

  function layout([mx, my]) {
    const cx = half * (1 + mx), cy = half * (1 + my), reach = Math.floor(look.isRound ? half : Math.hypot(Math.max(cx, size - cx), Math.max(cy, size - cy)));
    spot = `${mx},${my}`;
    place = { cx, cy, reach, ...layoutOf(size, cx, cy, reach) };
    echoes = createEchoes(reach, look);
    image.data.fill(0);
  }
  /** Where each contact was, faint when it is long ago. */
  function drawTrails({ now, trailMin, wake }, perNm) {
    back.fillStyle = '#000';
    back.fillRect(0, 0, size, size);
    const own = wake.pathOf('own').at(-1);
    for (const id of trailMin && own ? wake.ids() : []) {
      if (id !== 'own' && !seen.has(id)) continue;
      for (const p of wake.pathOf(id)) {
        const age = (now - p.at) / 60_000, way = { dx: p.dx - own.dx, dy: p.dy - own.dy }, r = milesOf(way) * perNm;
        if (age > trailMin || r > place.reach) continue;
        const v = Math.round((1 - age / trailMin * 0.72) * 255 * (0.8 + 0.2 * p.rough)), wide = Math.max(4, r * look.beamDeg * RAD * 1.5) * (0.8 + 0.35 * p.rough);
        back.save();
        back.translate(place.cx + way.dx * perNm, place.cy - way.dy * perNm);
        back.rotate(bearingOf(way) * RAD);
        back.fillStyle = `rgb(${v},${v},${v})`;
        back.beginPath();
        back.ellipse(0, 0, wide / 2, 2.6, 0, 0, 7);
        back.fill();
        back.restore();
      }
    }
    trail = back.getImageData(0, 0, size, size).data;
  }
  function paint(spokeNo, s, floor) {
    const level = echoes.levelsAt((spokeNo + 0.5) / PER_DEG, s, spokeNo % 3 === 0);
    for (let n = place.first[spokeNo]; n < place.first[spokeNo + 1]; n++) {
      const i = place.points[n], db = level[place.bin[i]] - floor, old = trail[i * 4];
      pixels[i] = db > 0 ? ECHO[Math.min(MOST_DB, db | 0)] : old > 12 ? TRAIL[old] : BLACK;
    }
  }
  function scan(count) {
    const now = scene();
    if (!now.at) return;
    if (`${now.middle[0]},${now.middle[1]}` !== spot) { layout(now.middle); at = 0; trail = null; count = SPOKES; }
    const perNm = half / now.halfNm, contacts = reachable(now.contacts), s = { ...now, perNm, contacts }, floor = floorOf(now.gain), live = new Set(contacts.map(c => c.id));
    for (const id of seen.keys()) if (!live.has(id)) seen.delete(id);
    if (count >= SPOKES) for (const c of contacts) if (isSeen(c)) seen.set(c.id, { dx: c.dx, dy: c.dy });
    for (let i = 0; i < count; i++) {
      if (at === 0 || !trail) drawTrails(s, perNm);
      paint(at, s, floor);
      for (const c of contacts) if (Math.floor(c.deg * PER_DEG) === at) { if (isSeen(c)) seen.set(c.id, { dx: c.dx, dy: c.dy }); else seen.delete(c.id); }
      at = (at + 1) % SPOKES;
    }
    ctx.putImageData(image, 0, 0);
  }
  function renew() { at = 0; trail = null; scan(SPOKES); }

  function turn(time) {
    if (!canvas.isConnected) { isShown = isTurning = false; return; }
    if (!canvas.offsetParent) isShown = false;
    else if (!isShown) { isShown = true; last = time; renew(); onShown(); }
    else if (time - last >= FRAME_MS) {
      due = Math.min(SPOKES / 4, due + (time - last) * look.rpm * SPOKES / 60_000);
      last = time;
      scan(Math.floor(due));
      due %= 1;
    }
    view.requestAnimationFrame(turn);
  }
  /** The dock takes a tab in the background off the page, and the canvas with it. */
  function wake() {
    if (isTurning) return;
    isTurning = true;
    canvas.ownerDocument.defaultView.requestAnimationFrame(turn);
  }
  wake();
  return { renew, wake, seen };
}
