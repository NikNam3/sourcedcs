'use strict';

// The way the ship is going to sail, as points round her: her planned track, straight parts and turns. Pure.
//   routeAhead(steering, at, now) -> { line: [{ dx, dy }], turns: [{ dx, dy, at }] }     `at` when a turn starts

import { awayFrom, wayOf } from './sea-plane.js';
import { turnOf } from '../dial.js';

const AHEAD_MS = 100 * 60_000, STEPS = 12;

/** A turn as it is sailed: even steps from the old course to the new one, so long that they end where the next part starts. */
function turnPoints(from, to, courseFrom, { turn, courseDeg }) {
  const short = turnOf(courseDeg - courseFrom), by = turn === 'L' ? (short > 0 ? short - 360 : short) : (short < 0 ? short + 360 : short);
  const steps = Array.from({ length: STEPS }, (_, i) => wayOf(courseFrom + by * (i + 0.5) / STEPS, 1));
  const sum = steps.reduce((s, p) => ({ dx: s.dx + p.dx, dy: s.dy + p.dy }), { dx: 0, dy: 0 });
  const long = Math.hypot(to.dx - from.dx, to.dy - from.dy) / Math.max(0.01, Math.hypot(sum.dx, sum.dy));
  let p = from;
  return steps.map((s) => { p = { dx: p.dx + s.dx * long, dy: p.dy + s.dy * long }; return p; });
}

export function routeAhead(steering, at, now) {
  const track = steering?.track ?? [], line = [{ dx: 0, dy: 0 }], turns = [];
  for (const [i, part] of track.entries()) {
    if (part.toAt <= now || part.fromAt > now + AHEAD_MS) continue;
    const next = track[i + 1], from = awayFrom(at, part.at), isNow = part.fromAt <= now;
    const to = next ? awayFrom(at, next.at) : (() => { const w = wayOf(part.courseDeg, part.kt * (part.toAt - part.fromAt) / 3_600_000); return { dx: from.dx + w.dx, dy: from.dy + w.dy }; })();
    if (part.turn && !isNow) turns.push({ ...from, at: part.fromAt });
    if (!isNow) line.push(from);
    if (part.turn && !isNow && i > 0) line.push(...turnPoints(from, to, track[i - 1].courseDeg, part));
    line.push(to);
  }
  return { line, turns };
}
