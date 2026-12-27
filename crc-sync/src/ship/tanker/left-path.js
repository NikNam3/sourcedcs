'use strict';

// Left turn, line, left turn: how the tanker gets from one place and heading to another (measured: the recovery tanker's patterns are left-hand, and a
// way it can really fly is the one it keeps). Pure, on a plane of NM (plane.js): a pose is { x, y, h }, h degrees true.
//   leftPath(from, to, r1Nm, r2Nm) -> { nm, points: [{ x, y, nm }] } | null   `nm` along it; the last point is `to`. null: one turn inside the other

const RAD = Math.PI / 180;
const FULL = 2 * Math.PI;
const EVERY_NM = 1.2; // in a turn (measured with it)
const LINE_NM = 1.3;  // a shorter line gets no place of its own

const mod = (rad) => ((rad % FULL) + FULL) % FULL;
const centre = ({ x, y }, h, r) => ({ x: x - r * Math.cos(h), y: y + r * Math.sin(h) });
const onTurn = (c, r, h) => ({ x: c.x + r * Math.cos(h), y: c.y - r * Math.sin(h) });

function leftPath(from, to, r1, r2) {
  const [h1, h2] = [from.h * RAD, to.h * RAD];
  const [c1, c2] = [centre(from, h1, r1), centre(to, h2, r2)];
  const apart = Math.hypot(c2.x - c1.x, c2.y - c1.y);
  if (apart <= Math.abs(r1 - r2)) return null;
  const course = Math.atan2(c2.x - c1.x, c2.y - c1.y) + Math.asin((r2 - r1) / apart);
  const line = Math.sqrt(apart ** 2 - (r1 - r2) ** 2);
  const [turn1, turn2] = [mod(h1 - course), mod(course - h2)];
  const points = [];
  const turn = (c, r, h, by, before) => {
    const n = Math.ceil(by * r / EVERY_NM);
    for (let k = 1; k <= n; k++) points.push({ ...onTurn(c, r, h - by * k / n), nm: before + by * r * k / n });
  };
  turn(c1, r1, h1, turn1, 0);
  if (line > LINE_NM) points.push({ ...onTurn(c2, r2, course), nm: turn1 * r1 + line });
  turn(c2, r2, course, turn2, turn1 * r1 + line);
  const nm = turn1 * r1 + line + turn2 * r2;
  if (points.at(-1)?.nm !== nm) points.push({ x: to.x, y: to.y, nm });
  return { nm, points };
}

module.exports = { leftPath };
