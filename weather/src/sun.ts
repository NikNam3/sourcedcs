// Sunrise and sunset, copied from crc-sync/src/flight/sun.js (NOAA's solar equations; its head says more). The two are
// separate images with no common library, so the formula is copied and tests/sun-parity.test.ts holds them equal. This
// theater never sees a polar day, so there is no answer for one here.

const DAY_MS = 86_400_000;
const MIN_MS = 60_000;
const ZENITH = 90.833;
const RAD = Math.PI / 180;

const sin = (deg: number): number => Math.sin(deg * RAD);
const cos = (deg: number): number => Math.cos(deg * RAD);
const mod360 = (deg: number): number => ((deg % 360) + 360) % 360;

/** The sun's declination (deg) and the equation of time (min) at `ms`. */
function solar(ms: number): { decl: number; eqTime: number } {
  const t = (ms / DAY_MS + 2440587.5 - 2451545) / 36525;
  const l0 = mod360(280.46646 + t * (36000.76983 + t * 0.0003032));
  const m = 357.52911 + t * (35999.05029 - 0.0001537 * t);
  const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const c =
    sin(m) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
    sin(2 * m) * (0.019993 - 0.000101 * t) +
    sin(3 * m) * 0.000289;
  const omega = 125.04 - 1934.136 * t;
  const lambda = l0 + c - 0.00569 - 0.00478 * sin(omega);
  const obliquity = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60 + 0.00256 * cos(omega);
  const decl = Math.asin(sin(obliquity) * sin(lambda)) / RAD;
  const y = Math.tan((obliquity / 2) * RAD) ** 2;
  const eqTime =
    (4 *
      (y * sin(2 * l0) -
        2 * e * sin(m) +
        4 * e * y * sin(m) * cos(2 * l0) -
        0.5 * y * y * sin(4 * l0) -
        1.25 * e * e * sin(2 * m))) /
    RAD;
  return { decl, eqTime };
}

/** Sunrise (-1) or sunset (+1) of the UTC day that starts at `dayStart`, with the sun's place as at `ms`. */
function event(lat: number, lon: number, dayStart: number, ms: number, sign: -1 | 1): number {
  const { decl, eqTime } = solar(ms);
  const hourAngle = Math.acos((cos(ZENITH) - sin(lat) * sin(decl)) / (cos(lat) * cos(decl))) / RAD;
  return dayStart + (720 - 4 * lon - eqTime + sign * 4 * hourAngle) * MIN_MS;
}

/** Sunrise and sunset of the UTC day that holds `dayMs`, at `lat` (north +) and `lon` (east +). */
export function sunTimes(lat: number, lon: number, dayMs: number): { riseMs: number; setMs: number } {
  const dayStart = Math.floor(dayMs / DAY_MS) * DAY_MS;
  const noon = dayStart + (720 - 4 * lon) * MIN_MS;
  const at = (sign: -1 | 1): number =>
    Math.round(event(lat, lon, dayStart, event(lat, lon, dayStart, noon, sign), sign));
  return { riseMs: at(-1), setMs: at(1) };
}
