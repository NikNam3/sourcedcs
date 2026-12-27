'use strict';

// The jets from above, nose up, in metres: right half given, the left mirrored. Wings folded or swept as parked, spread on a catapult.
//   shapeOf(type, isSpread) -> { outline, top, key }   path texts; `top` is drawn on it (canopy, fins, the Hawkeye's dome). A type of no air wing is a Hornet
//   middleOf(type)   how far aft of its middle the side number stands

const both = (h) => `M${h.map(p => p.join(' ')).join('L')}L${[...h].reverse().map(([x, y]) => `${-x} ${y}`).join('L')}Z`, bothLines = (l) => l.map(([a, b]) => `M${a}L${b}M${-a[0]} ${a[1]}L${-b[0]} ${b[1]}`).join('').replaceAll(',', ' ');
const hornet = (w) => both([[0, -8.6], [0.35, -7.7], [0.65, -6.3], [0.8, -4.9], [1.05, -3.6], [1.5, -2.4], [1.85, -0.9], ...w, [1.9, 3.5], [1.75, 4.7], [3.6, 6.4], [3.6, 7.7], [1.65, 7.4], [1.35, 8.5], [0.2, 8.5]]);
const tomcat = (w) => both([[0, -9.6], [0.45, -8.1], [0.75, -6.4], [0.85, -4.9], [1.7, -4.5], [2.2, -3], [3, -0.8], ...w, [2.7, 5.2], [2.7, 5.9], [5, 8], [4.9, 9], [2.5, 8.1], [2.2, 9.5], [1, 9.5], [0.8, 7.7], [0, 8.2]]);
const oval = (y, a, b) => `M0 ${y - b}A${a} ${b} 0 1 1 0 ${y + b}A${a} ${b} 0 1 1 0 ${y - b}Z`;
const SHAPE = {
  FA18: hornet([[4.2, 0.6], [4.2, 3.1]]),
  FA18S: hornet([[6.1, 1], [6.1, 3.1]]),
  F14: tomcat([[5.1, 5.3], [4.9, 6.5], [3.4, 5.4]]),
  F14S: tomcat([[9.7, 1.7], [9.7, 2.9], [3.2, 3]]),
  E2: both([[0, -8.8], [0.7, -8.1], [1.1, -6.7], [1.1, -3.7], [2.5, -3.7], [2.6, -5.9], [3.7, -5.9], [3.8, -3.4], [4.4, -3], [4.4, 5.4], [3.7, 5.6], [3.5, 0.2], [1, 0.2], [0.7, 5.6], [3.9, 6], [3.9, 7.9], [0.4, 8.4]]),
  S3: both([[0, -8], [0.8, -7.2], [1.1, -5.6], [1.1, -2.2], [4.5, -1], [4.5, 1.6], [1.1, 1.4], [0.7, 5.5], [3.5, 6.3], [3.5, 7.7], [0.4, 8.1]]),
  H60: both([[0, -6.4], [0.8, -5.8], [1.2, -4.4], [1.2, 0.6], [0.4, 2], [0.3, 6], [1.8, 6], [1.8, 7.2], [0.2, 7.4]]),
};
const HORNET = `${oval(-5, 0.5, 1.5)}${bothLines([[[1.5, 3.8], [2.3, 6.2]]])}`, TOMCAT = `${oval(-5.6, 0.5, 2)}${bothLines([[[1.9, 4.6], [2.2, 7.6]]])}`;
const TOP = { FA18: HORNET, FA18S: HORNET, F14: TOMCAT, F14S: TOMCAT, E2: oval(1.4, 3.6, 3.6), S3: oval(-5.8, 0.6, 1), H60: 'M-.6 -5L.6 -5M0 -4V6' };
const MID = { E2: 1.4, S3: 0, H60: -2, F14: 2.4 };

export function shapeOf(type, isSpread = false) {
  const known = SHAPE[type] ? type : 'FA18', key = isSpread && SHAPE[`${known}S`] ? `${known}S` : known;
  return { key, outline: SHAPE[key], top: TOP[key] };
}
export const middleOf = (type) => MID[type] ?? 1.6;
