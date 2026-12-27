'use strict';
// Merchant ships for the mockup, no part of the plan: each goes to and fro on a straight line. Places as in planner.js, NM.
const TRAFFIC = (() => {
  const LANES = [[-20, -9, 34, -3, 14, 0.18], [30, 9, -14, 14, 11, 0.24], [-6, -20, 6, 22, 16, 0.55], [26, -14, -4, -18, 9, 0.7], [-22, 12, 18, 3, 18, 0.05]];
  /** Every ship at a time: place, course, knots. */
  const at = (t) => LANES.map(([ax, ay, bx, by, kt, p], i) => { const len = Math.hypot(bx - ax, by - ay), u = (p * 2 * len + (t - 840) * kt / 60) % (2 * len), out = u < len, k = (out ? u : 2 * len - u) / len, h = PL.n360(Math.atan2(bx - ax, by - ay) * 180 / Math.PI + (out ? 0 : 180)); return { id: i + 1, x: ax + (bx - ax) * k, y: ay + (by - ay) * k, h, kt }; });
  return { at };
})();
