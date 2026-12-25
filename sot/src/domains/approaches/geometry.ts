// Do the places and altitudes of a published approach fit together (docs/adr/0215)? A figure read wrongly off a chart shows
// here: a fix beside the final course, an arc that does not reach its fixes, an altitude that rises towards the runway. Pure.

import { projectionAt, type Xy } from '../airspaces/plane.ts';
import type { Approach, Start } from './validate.ts';

const BESIDE_NM = 0.3; // a fix off the final course
const OFF_ARC_NM = 0.3;
const COURSE_DEG = 15; // the printed course is magnetic: more than any variation the maps have

type Place = { lat: number; lon: number };

export function geometryProblem(approach: Approach): string | null {
  const { navaid, course, starts, final, missedAt, missed } = approach;
  const plane = projectionAt([missedAt.lat, missedAt.lon]);
  const xy = ({ lat, lon }: Place): Xy => plane.to([lat, lon]);
  const nm = (a: Place, b: Place): number => Math.hypot(xy(a).x - xy(b).x, xy(a).y - xy(b).y);
  const [first] = final;
  if (first === undefined) return 'final has no fix';

  const names = starts.map(({ name }) => name);
  if (names.includes(null) ? starts.some(({ name }) => name !== null) : new Set(names).size !== names.length) {
    return 'starts: HI and LO once each, or none with a name';
  }

  // The missed approach point is the origin; the first fix gives the final course.
  const far = xy(first);
  const length = Math.hypot(far.x, far.y);
  if (length < 3) return 'final must begin at least 3 NM before the missed approach point';
  const along = (p: Place): number => (xy(p).x * far.x + xy(p).y * far.y) / length;
  const beside = (p: Place): number => Math.abs(xy(p).x * far.y - xy(p).y * far.x) / length;

  const flown = (Math.atan2(-far.x, -far.y) * 180) / Math.PI;
  const off = Math.abs(((flown - course + 540) % 360) - 180);
  if (off > COURSE_DEG) return `final leads ${flown.toFixed(0)} true, not near the course ${String(course)}`;

  for (const [i, fix] of final.entries()) {
    if (beside(fix) > BESIDE_NM) return `${fix.fix} is ${beside(fix).toFixed(1)} NM beside the final course`;
    const next = final[i + 1];
    if (along(next ?? missedAt) >= along(fix)) return `${(next ?? missedAt).fix} does not come after ${fix.fix}`;
    if (next !== undefined && next.minFt > fix.minFt) return `${next.fix} is higher than ${fix.fix} before it`;
  }

  const startProblem = ({ fix, minFt, arcNm, lat, lon }: Start): string | null => {
    if (minFt < first.minFt) return `the start ${fix} is lower than ${first.fix} after it`;
    if (arcNm === null) return null;
    if (navaid === null) return `the arc from ${fix} needs its navaid`;
    const apart = [{ fix, lat, lon }, first].find((p) => Math.abs(nm(navaid, p) - arcNm) > OFF_ARC_NM);
    return apart === undefined
      ? null
      : `${apart.fix} is ${nm(navaid, apart).toFixed(1)} NM from ${navaid.name}, not on its arc`;
  };
  for (const start of starts) {
    const problem = startProblem(start);
    if (problem !== null) return problem;
  }
  return missed.climbFt <= approach.thresholdFt ? 'missed.climbFt is not above the runway' : null;
}
