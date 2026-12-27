'use strict';

// What is painted on the deck of a Nimitz ship, in metres ahead of her middle and right of it, traced from two photos from above: USS Nimitz with an almost
// empty deck (the paint) and USS Abraham Lincoln, U.S. Navy 060725-N-7981E-170 (the 72, the catapult tracks). Both were laid over DCS's catapults,
// elevators and runway line. The landing area is drawn along its own middle line: `a` metres forward along it from DCS's touchdown point, `c` right of it.
//   JBD      the blast deflectors in the order of the catapults: [ahead, right, length, width]
//   LIFTS    the elevators in the order of their numbers: [ahead, right], …
//   paint(X, Y, K)   the drawing that never changes, as markup; X, Y metres to pixels, K pixels a metre

import { html } from '../html.js';

const T = 9.14 * Math.PI / 180;
const on = (a, c) => [-45 + a * Math.cos(T) + c * Math.sin(T), -10.49 - a * Math.sin(T) + c * Math.cos(T)];
const run = (n, from, step) => Array.from({ length: n }, (_, i) => from + i * step);
const HULL = [[171, -12.6], [173, 13], [150, 15.2], [113, 18.6], [95, 20.2], [70.5, 38], [-87, 38], [-111, 37], [-113, 31], [-126, 30.6], [-143, 27.8], [-149, 21],
  [-159, 21.4], [-161, -17], [-122.5, -19.6], [-117.2, -38.4], [13, -37.8], [22, -39.2], [35, -41.2], [64.5, -41.2], [94, -19.2], [102, -18.2], [150, -14.4]];
const ISLAND = [[-64, 24.7], [-41.6, 23.6], [-35.5, 25.3], [-35, 38.5], [-44, 41.5], [-71, 42], [-76.6, 38], [-74, 31], [-66, 30]], TOPS = [[-70.5, 35.5, 4],
  [-40.5, 33.5, 4], [-47, 28.5, 2.2], [-55, 30, 1.6]]; // round platforms and domes: f, r, radius
export const LIFTS = [[[16.8, 38], [16.8, 20.7], [39, 20.7], [39.3, 29.5], [44.6, 38]], [[-31.2, 38], [-31, 20.7], [-9, 20.7], [-8.6, 29.5], [-3.4, 38]], [[-111.5, 32],
  [-109.6, 25], [-109.8, 20], [-88.2, 20], [-86.6, 30], [-84, 38]], [[-114.2, -38.4], [-114.4, -22.4], [-93.4, -22.2], [-88.2, -38.2]]];
export const JBD = [[41.5, 14, 5.1, 11.8], [36.8, -9.2, 4.9, 11.6], [-56, -25.2, 4.8, 11.4], [-73.8, -36.7, 4.7, 7.6]]; // blast deflectors: f, r, length, width
const TRACKS = [[[59.6, 18.3], [164, 9.1]], [[58.8, -4], [162.5, -7.3]], [[-37.4, -20.9], [66.3, -29.5]], [[-55, -33.4], [50, -32.8]]];
const BLOCKS = run(11, -97.7, 22.95), GOLD = run(9, -118, 27.5), WIRES = [[[-109.5, -19], [-105, 18]], [[-97.6, -21], [-93, 16.2]], [[-85.4, -23], [-80.7, 14.3]],
  [[-73.4, -24.9], [-68.5, 12.4]]];

  /** Foul lines beside the landing area, and the lines of the same paint along the catapults: red and white in turn, 6 ft each. To starboard they swing out round the arresting gear, as in both photos; DCS's ship has them in red and white (Supercarrier guide p. 18), in the photos only the white shows. */
const FOUL = [[[-107, 15.5], [-68.3, 15.5], [-64.6, 19.2], [-22, 19.2], [32, 15.9], [142, 15.9]], [[-75, -19.5], [46, -19.5]], [[-72, -25], [0, -25.6]]],
  DASHED = [[[43.5, 9.8], [168, 5.7]], [[47.7, 6.2], [156, -4]], [[50, 33], [77, 31]]];
const BOXES = [[71.5, 5, 3.6, 2.3], [82, 4.9, 6.2, 3.3], [-50.5, 12.2, 6.3, 3.5], [-4.3, 13, 6.3, 3.3]], ZONE = [[87.5, -15.6], [105.6, 2.8], [117, 2.8], [124, -5],
  [123.6, -16.4]];
/** Helicopter spots: the line across, the line ahead with a gap for the number. */
const HELO = [[8, null, [[-86, -31.8], [-80, -31.8]], [-89, -31.8]], [6, [[-39.3, -37.8], [-39.3, -22]], [[-39.3, -29.5], [-31.3, -29.5], [-26, -29.5],
  [-19.4, -29.5]], [-28.7, -29.5]], [5, [[-9.1, -37.8], [-9.1, -21.6]], [[-9.1, -29.5], [-1, -29.5], [4.4, -29.5], [11, -29.5]], [1.7, -29.5]], [4, [[20, -39],
  [20.4, -23]], [[20.2, -29.4], [28.2, -29.4], [33.7, -29.3], [40.2, -29.3]], [31, -29.4]], [3, [[52.8, -41], [55.2, -29.2]], [[54.6, -32.2], [62.4, -33.4],
  [67.8, -34.2], [71.6, -34.8]], [65, -33.8]], [2, [[113.3, -17.2], [114.4, -2.4]], [[114, -10.4], [121.6, -10.4], [127.2, -10.4], [133.6, -10.4]], [124.4, -10.4]]];
const NUMBER = [[[169, -5], [169, -0.4], [167, -0.4], [157, -2.6], [157, -4.4], [167, -2.2], [167, -5]], [[169, 0.6], [169, 5.2], [162, 5.2], [162, 2.3],
  [159, 2.3], [159, 5.2], [157, 5.2], [157, 0.6], [164, 0.6], [164, 3.4], [167, 3.4], [167, 0.6]]];

export function paint(X, Y, K) {
  const line = (p) => p.map(([f, r], i) => `${i ? 'L' : 'M'}${X(f)} ${Y(r)}`).join(''), lines = (list) => list.map(line).join('');
  const area = (l) => line(l.map(([a, c]) => on(a, c))), stripe = (a1, a2, c1, c2) => `${area([[a1, c1], [a2, c1], [a2, c2], [a1, c2]])}Z`;
  const boxes = (list) => list.map(([f, r, l, w]) => `${line([[f, r], [f + l, r], [f + l, r + w], [f, r + w]])}Z`).join('');
  const path = (cls, d) => html`<path class="${cls}" d="${d}"/>`, dot = (cls, [f, r, n]) => html`<circle class="${cls}" cx="${X(f)}" cy="${Y(r)}" r="${n * K}"/>`;
  const pairs = (p) => p.reduce((o, q, i) => o + (i % 2 ? line([p[i - 1], q]) : ''), '');
  const tracks = TRACKS.map(([p, q]) => `${[-0.8, 0.8].map(z => line([[p[0], p[1] + z], [q[0], q[1] + z]])).join('')}M${X(p[0])} ${Y(p[1])}h${4 * K}`).join('');
  const ramp = `${line([[-160.4, -5.2], [-157.9, -5.2], [-156, 19.4], [-158.6, 19.6]])}Z`, sides = [-113.5, 150];
  const white = [ramp, stripe(...sides, -9.5, -8.4), stripe(...sides, 8.9, 10), ...BLOCKS.flatMap(a => [stripe(a - 1.6, a + 1.6, -12.4, -8.5), stripe(a - 1.6, a + 1.6, 9, 12.7)]), stripe(...sides, -0.45, 0.45)].join('');
  const foul = FOUL.map(area).join('') + lines(DASHED);
  return html`<clipPath id="nimitz-hull"><path d="${line(HULL)}Z"/></clipPath>${path('hull', `${line(HULL)}Z`)}<g clip-path="url(#nimitz-hull)">${path('liftr', lines(LIFTS))}${path('lift', lines(LIFTS))}${path('zone', line(ZONE))}
    ${path('hel', HELO.map(([, a, b]) => (a ? line(a) : '') + pairs(b)).join(''))}${HELO.map(([n, , , [f, r]]) => html`<text class="hn" transform="translate(${X(f)} ${Y(r)}) rotate(90)" text-anchor="middle" dominant-baseline="central">${n}</text>`)}
    ${path('wire', lines(WIRES))}${path('wht', white)}${path('thin', [-12.2, 12.5].map(c => area([[sides[0], c], [sides[1], c]])).join(''))}${path('gold', GOLD.map(a => stripe(Math.max(a, sides[0]), a + 13.75, -0.45, 0.45)).join(''))}
    ${path('red', foul)}${path('dash', foul)}${path('trk', tracks)}${path('jbd', boxes(JBD))}${path('box', boxes(BOXES))}${path('num', NUMBER.map(p => `${line(p)}Z`).join(''))}${path('edge', lines([[[64.5, -41.2], [94, -19.2]], [[170, -12.6], [172, 13]]]))}</g>
    ${WIRES.flat().map(p => dot('shv', [...p, 0.55]))}${path('isl', `${line(ISLAND)}Z`)}${TOPS.map(t => dot('isl', t))}`;
}
