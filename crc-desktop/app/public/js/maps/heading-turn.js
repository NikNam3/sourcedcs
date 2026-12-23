'use strict';

// A heading drawn from an aircraft: magnetic, to the nearest 5 degrees, as headings are given (docs/adr/0164 §3).

import { bearingDeg, haversineM, projectPos } from '../geo.js';
import { toMagneticDisplay } from '../magnetic.js';

const STEP_DEG = 5;

/** @returns {{ heading: number, to: { lat: number, lon: number } }|null} 5 to 360, and the end of its line; null while the variation is unknown */
export function turnToward(from, pointer, magnetic = toMagneticDisplay) {
  const trueDeg = bearingDeg(from.lat, from.lon, pointer.lat, pointer.lon);
  const seen = magnetic(trueDeg, from.lat, from.lon);
  if (seen === null) return null;
  const heading = Math.round(seen / STEP_DEG) * STEP_DEG % 360 || 360;
  const [lat, lon] = projectPos(from.lat, from.lon, trueDeg + heading - seen, haversineM(from.lat, from.lon, pointer.lat, pointer.lon));
  return { heading, to: { lat, lon } };
}
