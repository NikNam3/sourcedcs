// Whether a run got bigger or slower: pure arithmetic over its samples.

/** Least-squares slope of `[[x, y]]`, y per x. */
export function slope(points) {
  const n = points.length;
  const mx = points.reduce((a, [x]) => a + x, 0) / n;
  const my = points.reduce((a, [, y]) => a + y, 0) / n;
  const up = points.reduce((a, [x, y]) => a + (x - mx) * (y - my), 0);
  const down = points.reduce((a, [x]) => a + (x - mx) ** 2, 0);
  return down === 0 ? 0 : up / down;
}

export function median(xs) {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[s.length >> 1];
}

/** The samples after the warm-up: a run fills up before it is steady. */
export const steady = (samples, warmupMin) => samples.filter(s => s.minute >= warmupMin);

/** `{ perHour, from, to }` of one number of the samples. */
export function growth(samples, read) {
  const points = samples.map(s => [s.minute / 60, read(s)]);
  return { perHour: slope(points), from: points[0][1], to: points.at(-1)[1] };
}

/**
 * Per ticker its median run in the first and the last third of the samples, milliseconds at the run's usual number of strips:
 * more strips are more work, not a slower server.
 */
export function slowdown(samples) {
  const third = Math.max(1, Math.floor(samples.length / 3));
  const names = new Set(samples.flatMap(s => Object.keys(s.tickMs)));
  const work = (s) => s.active + 1;
  const usual = median(samples.map(work));
  const over = (part, name) => median(part.map(s => (s.tickMs[name] ?? 0) / work(s))) * usual;
  return [...names].map(name => ({ name, from: over(samples.slice(0, third), name), to: over(samples.slice(-third), name) }))
    .sort((a, b) => b.to - a.to);
}
