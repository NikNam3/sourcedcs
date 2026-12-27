'use strict';
// The radar's tracker: course, speed and closest approach worked out from where a ship was seen, so a new one needs time and a turning one lags.
// Times: Furuno FAR-21x7 manual 3.1 and 3.5: first vector after 20 turns of the antenna, steady after 60, one to two minutes to settle after a turn.
// Closest approach as a tracking radar gives it: both ships hold the course and speed they have now. The planned route is not in it.
const makeTracker = (video, LIMIT) => {
  const TREND = 20 / 24, STEADY = 60 / 24, WINDOW = 1.5, since = new Map(); let before = -1;
  const slope = (l, k) => { const n = l.length, mt = l.reduce((a, p) => a + p.t, 0) / n, m = l.reduce((a, p) => a + p[k], 0) / n; let up = 0, down = 0; for (const p of l) { up += (p.t - mt) * (p[k] - m); down += (p.t - mt) ** 2; } return down ? up / down * 60 : 0; };
  /** @returns {Map<string, { stage: 'new'|'trend'|'steady', h?: number, kt?: number, cpa?: { nm: number, min: number, close: boolean } }>} the ships the radar sees */
  return (now, own) => {
    const out = new Map(), fresh = before < 0 || now < before || now - before > 1; before = video.seen.size ? now : -1; /* first look, or back after a while: the set tracked on meanwhile */ if (fresh) since.clear();
    for (const id of since.keys()) if (!video.seen.get(id)?.ok) since.delete(id);
    for (const [id, p] of video.seen) {
      if (!p.ok) continue; if (!since.has(id)) since.set(id, fresh ? -Infinity : now); const age = now - since.get(id); if (age < TREND) { out.set(id, { stage: 'new' }); continue; }
      const l = video.past.get(id).filter(q => q.t >= now - WINDOW - 0.25 && q.t >= since.get(id) - 0.25), vx = slope(l, 'x'), vy = slope(l, 'y'), rad = Math.PI / 180;
      const wx = vx - own.kt * Math.sin(own.h * rad), wy = vy - own.kt * Math.cos(own.h * rad), w2 = wx * wx + wy * wy, hours = w2 < 0.01 ? 0 : -(p.dx * wx + p.dy * wy) / w2, nm = Math.hypot(p.dx + wx * hours, p.dy + wy * hours), min = hours * 60;
      out.set(id, { stage: age < STEADY ? 'trend' : 'steady', h: (Math.atan2(vx, vy) / rad + 360) % 360, kt: Math.hypot(vx, vy), cpa: { nm, min, close: nm < LIMIT.nm && min > 0 && min < LIMIT.min } });
    }
    return out;
  };
};
