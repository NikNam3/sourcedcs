'use strict';

// The wind an aircraft flies in, and what it makes of its heading and airspeed. Pure. A wind here is where the air goes:
// { eastKt, northKt }, true. (The PAR's needed heading, par/headings.js, starts from a measured ground track instead.)

const { MS_PER_KT } = require('./units');

const RAD = Math.PI / 180;
const STILL = Object.freeze({ eastKt: 0, northKt: 0 });
const norm = (deg) => ((deg % 360) + 360) % 360;

const vector = (deg, kt) => ({ eastKt: kt * Math.sin(deg * RAD), northKt: kt * Math.cos(deg * RAD) });
const polar = ({ eastKt, northKt }) => ({ deg: norm(Math.atan2(eastKt, northKt) / RAD), kt: Math.hypot(eastKt, northKt) });
const plus = (a, b, sign = 1) => ({ eastKt: a.eastKt + sign * b.eastKt, northKt: a.northKt + sign * b.northKt });

/** Heading and true airspeed in `wind`: the course and speed over the ground, `{ deg, kt }`. */
const overGround = (hdg, kt, wind) => polar(plus(vector(hdg, kt), wind));

/** Course and speed over the ground in `wind`: the direction and speed through the air, `{ deg, kt }`. */
const throughAir = (course, kt, wind) => polar(plus(vector(course, kt), wind, -1));

/** The heading that makes good `course` at true airspeed `kt`; in a wind too strong for that, as near as it gets. */
function headingFor(course, kt, wind) {
  const toTheRight = wind.eastKt * Math.cos(course * RAD) - wind.northKt * Math.sin(course * RAD);
  return norm(course - Math.asin(Math.max(-1, Math.min(1, toTheRight / kt))) / RAD);
}

/**
 * The mission's wind at a height, straight between the heights the SOT gives, the lowest and the highest one beyond them.
 * @param {object|null} weather sim.weather's value (sim/weather-follower.js)
 * @param {number} altM metres above the sea
 * @returns {{ eastKt, northKt }} still air while the mission's winds are not known
 */
function windAt(weather, altM) {
  if (!weather?.aloft) return STILL;
  const { at2000, at8000 } = weather.aloft;
  const levels = [{ altM: 0, ...weather.wind }, { altM: 2000, ...at2000 }, { altM: 8000, ...at8000 }]
    .map(w => ({ altM: w.altM, ...vector(w.fromDegTrue + 180, w.speedMps / MS_PER_KT) }));
  const above = levels.findIndex(l => l.altM >= altM);
  if (above <= 0) return levels.at(above === 0 ? 0 : -1);
  const [a, b] = [levels[above - 1], levels[above]];
  const share = (altM - a.altM) / (b.altM - a.altM);
  return { eastKt: a.eastKt + share * (b.eastKt - a.eastKt), northKt: a.northKt + share * (b.northKt - a.northKt) };
}

module.exports = { STILL, overGround, throughAir, headingFor, windAt };
