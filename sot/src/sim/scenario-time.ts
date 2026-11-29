// DCS-gRPC's GetScenarioCurrentTime answers with an ISO 8601 string built from the mission date plus
// timer.getAbsTime(): the theater's LOCAL time of day, whatever suffix the string carries. Only the calendar
// fields are read. Ported from crc-sync's mission-clock.js.

// "2016-06-21T02:40:07Z", "...+00:00", "...T02:40:07.5". The suffix is not trusted.
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?/;

/** A DCS scenario datetime to its LOCAL wall-face as epoch ms (read as if it were UTC), or null. */
export function parseScenarioLocalMs(datetime: string): number | null {
  const m = ISO_RE.exec(datetime);
  if (m === null) return null;
  const frac = m[7] === undefined ? 0 : Math.round(Number(`0.${m[7]}`) * 1000);
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]), frac);
  return Number.isFinite(ms) ? ms : null;
}
