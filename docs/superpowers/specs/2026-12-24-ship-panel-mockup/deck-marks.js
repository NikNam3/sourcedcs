'use strict';
// What is painted on the deck, in metres, traced from a photo of USS Abraham Lincoln (CVN 72) from above (U.S. Navy 060725-N-7981E-170) laid over DCS's catapults, elevators and runway line; the two agree to about 3 m.
// The landing area is drawn along its own middle line: `a` metres forward along it from DCS's touchdown point, `c` metres right of it.
const DeckMarks = (() => {
  const T = 9.14 * Math.PI / 180, on = (a, c) => [-45 + a * Math.cos(T) + c * Math.sin(T), -10.49 - a * Math.sin(T) + c * Math.cos(T)], run = (n, from, step) => Array.from({ length: n }, (_, i) => from + i * step);
  const HULL = [[172, -13], [174, 13.2], [152, 16], [109.5, 20.2], [94.7, 22], [87, 27], [78.4, 31], [72.6, 38], [-85, 38], [-109, 37], [-112, 34.2], [-125, 32.8], [-134, 28.5], [-145, 27.9], [-147, 23], [-160, 21], [-161.3, -17.1], [-123.5, -19.8], [-119.3, -38.6], [-88, -39.4], [13, -38], [22, -39.8], [41.5, -41.5], [64.2, -41.7], [94, -19.4], [127, -17]];
  const ISLAND = [[-64, 24.7], [-41.6, 23.6], [-35.5, 25.3], [-35, 38.5], [-44, 41.5], [-71, 42], [-76.6, 38], [-74, 31], [-66, 30]];
  const LIFTS = [[[16.6, 38.4], [16.6, 20.7], [37.6, 20.7], [37.6, 38.4]], [[-30.7, 38], [-30.7, 20.5], [-8, 20.5], [-8, 38]], [[-109, 36.6], [-109, 20], [-87.3, 20], [-87.3, 37.6]], [[-117, -38.6], [-113.5, -22.2], [-93.3, -22.2], [-89.7, -39.2]]];
  const JBD = [[40.6, 13.9, 5.2, 11.6], [36.5, -9.3, 4.9, 11.6], [-55.5, -25.2, 4.9, 11.5], [-73.5, -36.5, 4.8, 7.7]]; // blast deflectors: f, r, length, width
  const TRACKS = [[[59.6, 18.3], [164, 9.1]], [[58.8, -4], [162.5, -7.3]], [[-37.4, -20.9], [66.3, -29.5]], [[-55, -33.4], [48, -32.8]]];
  const BLOCKS = run(11, -97.7, 22.95), GOLD = run(8, -90.5, 27.5), WIRES = [-62.6, -50.6, -38.2, -25.8], FOUL = [[[-107, 16.4], [-73, 15.7], [-22, 19.2], [24, 17], [131, 16]], [[-74, -19.5], [-26, -21.3], [-7, -19.3]]];
  const BOXES = [[70.3, 5.1, 3.6, 2.2], [80.6, 5, 6.7, 3.2], [-50, 12.6, 6.5, 3], [-4.4, 13, 6.4, 3.2]], DASH = [[[43.5, 9.8], [163, 5.7]], [[47.7, 6.2], [154.4, -3.7]]];
  /** The fixed drawing. @param {(f: number) => number} X @param {(r: number) => number} Y @param {number} K pixels a metre */
  function svg(X, Y, K) {
    const line = (p) => p.map(([f, r], i) => `${i ? 'L' : 'M'}${X(f)} ${Y(r)}`).join(''), area = (l) => line(l.map(([a, c]) => on(a, c))), bar = (a1, a2, c1, c2) => `${area([[a1, c1], [a2, c1], [a2, c2], [a1, c2]])}Z`, box = ([f, r, l, w]) => `${line([[f, r], [f + l, r], [f + l, r + w], [f, r + w]])}Z`, path = (cls, d) => `<path class="${cls}" d="${d}"/>`;
    const tracks = TRACKS.map(([p, q]) => [-0.8, 0.8].map(z => line([[p[0], p[1] + z], [q[0], q[1] + z]])).join('') + `M${X(p[0])} ${Y(p[1])}h${4 * K}`).join('');
    return `<clipPath id="dkclip"><path d="${line(HULL)}Z"/></clipPath>${path('hull', `${line(HULL)}Z`)}<g clip-path="url(#dkclip)">${path('lift', LIFTS.map(line).join(''))}`
      + path('wire', WIRES.map(a => area([[a, -14], [a - 0.6, 18]])).join('')) + path('wht', [bar(-125, 150, -9.3, -8.5), bar(-125, 150, 9, 9.8), ...BLOCKS.flatMap(a => [bar(a - 1.6, a + 1.6, -12.3, -8.5), bar(a - 1.6, a + 1.6, 9, 12.7)]), bar(-125, 150, -0.35, 0.35)].join('')) + path('thin', [-12.1, 12.5].map(c => area([[-125, c], [150, c]])).join('')) + path('gold', GOLD.map(a => bar(a, a + 13.75, -0.4, 0.4)).join(''))
      + path('dash', FOUL.map(area).join('') + DASH.map(line).join('')) + path('trk', tracks) + path('jbd', JBD.map(box).join('')) + path('box', BOXES.map(box).join('')) + `<text class="num" transform="translate(${X(163.5)} ${Y(0.2)}) rotate(90)" text-anchor="middle" dominant-baseline="central">72</text></g>` + path('isl', `${line(ISLAND)}Z`);
  }
  return { HULL, ISLAND, LIFTS, JBD, TRACKS, svg };
})();
