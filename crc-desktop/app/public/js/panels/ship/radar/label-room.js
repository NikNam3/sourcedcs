'use strict';

// A free place for a label beside an aircraft: the nearest of eight directions where it covers nothing. Pure.
//   findRoom([x, y], w, h, taken, isInside) -> { box: [x, y, w, h], end: [x, y] } or null     `end` of the line to it

import { point } from '../dial.js';

const AWAY_PX = [16, 28, 42, 60, 78], SIDES = [315, 45, 270, 90, 225, 135, 0, 180];
const crossing = (a, b) => a[0] < b[0] + b[2] && a[0] + a[2] > b[0] && a[1] < b[1] + b[3] && a[1] + a[3] > b[1];

function boxAt([x, y], side, w, h) {
  const left = side > 180 ? x - w - 3 : side % 180 ? x + 3 : x - w / 2;
  const top = { 0: y - h - 2, 180: y + 2, 315: y - h + 6, 45: y - h + 6, 90: y - h / 2, 270: y - h / 2 }[side] ?? y - 6;
  return [left, top, w, h];
}

export function findRoom([x, y], w, h, taken, isInside) {
  for (const px of AWAY_PX) {
    for (const side of SIDES) {
      const p = point(x, y, px, side), end = [p.x, p.y], place = boxAt(end, side, w, h);
      if (isInside([place[0], place[1]]) && isInside([place[0] + w, place[1] + h]) && !taken.some(t => crossing(place, t))) return { box: place, end };
    }
  }
  return null;
}
