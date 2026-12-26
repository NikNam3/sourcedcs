// The mission's time from DCS-gRPC's TimerService: when it started (GetTimeZero) plus the seconds it has run (GetTime,
// which stands still in a pause). Both are the theater's LOCAL time. Not GetScenarioCurrentTime: DCS's time of day starts
// again at midnight while the date stays the mission's first, so that one falls back a day.

// A field that is 0 is not on the wire, so it reads as undefined.
export type TimeZero = { time?: number; day?: number; month?: number; year?: number };

/** The LOCAL wall-face as epoch ms (read as if it were UTC), or null when an answer is not one. */
export function scenarioLocalMs(zero: TimeZero, elapsedS = 0): number | null {
  const { time = 0, day, month, year } = zero;
  if (day === undefined || month === undefined || year === undefined) return null;
  const ms = Date.UTC(year, month - 1, day) + Math.round((time + elapsedS) * 1000);
  return Number.isFinite(ms) ? ms : null;
}
