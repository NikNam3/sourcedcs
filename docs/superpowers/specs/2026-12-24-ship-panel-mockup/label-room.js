'use strict';
// A free place for a label beside an aircraft: the nearest of eight directions where it covers nothing.
const LabelRoom = (() => {
  const SIDES = [315, 45, 270, 90, 225, 135, 0, 180], rad = Math.PI / 180, crossing = (a, b) => a[0] < b[0] + b[2] && a[0] + a[2] > b[0] && a[1] < b[1] + b[3] && a[1] + a[3] > b[1];
  /** A label of `w` by `h` at (x, y): its box and the end of its line, or null. @param {number[][]} boxes taken @param {(p: number[]) => boolean} inside is a point on the picture? @param {number[]} [sides] directions, best first */
  function find(x, y, w, h, boxes, inside, sides = SIDES) {
    for (const n of [16, 28, 42, 60, 78]) for (const a of sides) {
      const e = [x + n * Math.sin(a * rad), y - n * Math.cos(a * rad)], b = [a > 180 ? e[0] - w - 3 : a % 180 ? e[0] + 3 : e[0] - w / 2, a === 0 ? e[1] - h - 2 : a === 180 ? e[1] + 2 : a === 315 || a === 45 ? e[1] - h + 6 : a === 90 || a === 270 ? e[1] - h / 2 : e[1] - 6, w, h];
      if (inside([b[0], b[1]]) && inside([b[0] + w, b[1] + h]) && !boxes.some(q => crossing(b, q))) return { box: b, end: e };
    }
    return null;
  }
  return { find };
})();
