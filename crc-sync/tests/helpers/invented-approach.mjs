// Approach charts of an airfield that does not exist, as the SOT holds them: runway `end` with its threshold at `at`, the final
// course `courseTrue`, the TACAN 1 NM before the threshold. HI flies the 12 NM arc from `side` (1: it turns right round it), LO
// comes straight in.
import { createRequire } from 'node:module';
const { projectPos } = createRequire(import.meta.url)('../../src/geo.js');

const place = (p, deg, nm) => { const [lat, lon] = projectPos(p.lat, p.lon, deg, nm * 1852); return { lat, lon }; };
const VARIATION = 4;

export function inventedField({ at = { lat: 37, lon: 35.4 }, courseTrue = 233, side = 1 } = {}) {
  const back = courseTrue + 180;
  const mag = (deg) => Math.round(((deg - VARIATION + 719) % 360) + 1);
  const on = (nm) => place(at, back, nm);
  const tacan = on(1);
  const chart = {
    navaid: { name: 'QQT', ...tacan },
    course: mag(courseTrue),
    starts: [
      { name: 'HI', fix: 'QQHII', ...place(tacan, back - side * 50, 12), minFt: 8000, maxFt: 14000, arcNm: 12,
        hold: { course: mag(back - side * 50 + 180), turns: 'R', legNm: 9, minFt: 8000, maxFt: 14000 } },
      { name: 'LO', fix: 'QQLOO', ...on(13), minFt: 4000, maxFt: null, arcNm: null, hold: { course: mag(courseTrue), turns: 'L', legNm: 7, minFt: 4000, maxFt: 9000 } },
    ],
    final: [{ fix: 'QQLOO', ...on(13), minFt: 4000 }, { fix: 'QQFAF', ...on(6), minFt: 2100 }, { fix: 'QQSTP', ...on(3), minFt: 1150 }],
    faf: 'QQFAF', missedAt: { fix: 'QQMAP', ...on(0.8) }, descent: { angleDeg: 3, tchFt: 50 }, thresholdFt: 100,
    missed: { climbFt: 5000, fix: 'QQMIS', ...place(at, courseTrue, 12), hold: { course: mag(back), turns: 'R', legNm: 7, minFt: 5000, maxFt: 9000 } },
    source: 'QQ-CHARTS', cycle: '2026-11-26',
  };
  return { chart, geometry: { threshold: at, headingTrue: courseTrue, fafNm: null }, tacan, courseTrue, variation: VARIATION };
}
