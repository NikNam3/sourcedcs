// An approach chart of an airfield that does not exist: runway 09 at 40 N 20 E, its TACAN QQT on the final course 1 NM before
// the threshold. HI flies the 12 NM arc from the north, LO comes straight in from the west.

const NM = 1 / 60;
const EAST_NM = NM / Math.cos((40 * Math.PI) / 180);
/** `east` and `north` NM from the threshold. */
const at = (east: number, north = 0) => ({ lat: 40 + north * NM, lon: 20 + east * EAST_NM });

const HOLD = { course: 87, turns: 'R', legNm: 7, minFt: 4000, maxFt: 9000 };

export const INVENTED = {
  navaid: { name: 'QQT', ...at(-1) },
  course: 87,
  starts: [
    { name: 'HI', fix: 'QQHII', ...at(-1, 12), minFt: 8000, maxFt: 14000, arcNm: 12, hold: { ...HOLD, course: 177 } },
    { name: 'LO', fix: 'QQLOO', ...at(-13), minFt: 4000, maxFt: null, arcNm: null, hold: HOLD },
  ],
  final: [
    { fix: 'QQLOO', ...at(-13), minFt: 4000 },
    { fix: 'QQFAF', ...at(-6), minFt: 2100 },
    { fix: 'QQSTP', ...at(-3), minFt: 1100 },
  ],
  faf: 'QQFAF',
  missedAt: { fix: 'QQMAP', ...at(-0.5) },
  descent: { angleDeg: 3, tchFt: 50 },
  thresholdFt: 100,
  missed: { climbFt: 5000, fix: 'QQMIS', ...at(12), hold: { ...HOLD, course: 267, turns: 'L' } },
  source: 'QQ-CHARTS',
  cycle: '2026-11-26',
};
