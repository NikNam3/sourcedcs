'use strict';

// One part of a ship's track on the plane (plane.js): straight on, or an arc of the planned radius. Pure. A pose is
// { x, y, h }: NM, and the course in degrees true.

const { norm } = require('../flight-runtime/nav.js');
const { SHIP } = require('./tuning.js');

const RAD = Math.PI / 180;
const FULL_TURN_NM = 2 * Math.PI * SHIP.turnRadiusNm;

/** The pose after `nm` of a part: `S` straight, `R` or `L` an arc. */
function step(pose, kind, nm) {
  const h = pose.h * RAD;
  if (kind === 'S') return { x: pose.x + nm * Math.sin(h), y: pose.y + nm * Math.cos(h), h: pose.h };
  const side = kind === 'R' ? 1 : -1;
  const r = SHIP.turnRadiusNm;
  const to = h + side * nm / r;
  return { x: pose.x + side * r * (Math.cos(h) - Math.cos(to)), y: pose.y - side * r * (Math.sin(h) - Math.sin(to)), h: norm(to / RAD) };
}

const minutesOf = (nm, kt) => nm / kt * 60;

/** The poses along a part, no further apart than `everyNm`, the last one its end; the first is not among them. */
function* alongPart(pose, kind, nm, everyNm) {
  const n = Math.max(1, Math.ceil(nm / everyNm));
  for (let i = 1; i <= n; i++) yield step(pose, kind, nm * i / n);
}

module.exports = { RAD, FULL_TURN_NM, step, minutesOf, alongPart };
