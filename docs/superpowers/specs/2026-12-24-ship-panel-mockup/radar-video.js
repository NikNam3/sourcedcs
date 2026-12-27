'use strict';
// What the bridge's radar receives, one bearing after the other, as the antenna turns: ships, land, sea clutter and noise in decibels, then the colour of each picture point.
// Look: the two ship-radar captures in NTSB MAR-20/02 fig. 6 (yellow echoes as wide as the beam, weak ones green, a solid trail behind each, clutter round the ship, no turning line).
// Antenna: X-band, beam and turning rate of a 6.5 ft Furuno FAR-2127 (its manual, SP-1). The AN/SPS-73's own values were not found.
const RadarVideo = (() => {
  const SPOKES = 1440, CENTRE = Math.PI / 180, HORIZON = 26, BRIDGE = { rpm: 24, beam: 1.23, step: 0.25, memory: 30, land: 0, square: false, straight: true, speed: () => 1 };
  /** Pulse length on each range scale, NM: how deep an echo is. */
  const pulse = (range) => (range <= 1.5 ? 0.012 : range <= 3 ? 0.025 : range <= 6 ? 0.045 : range <= 12 ? 0.06 : 0.1);
  /** Value noise over the sea chart, 0 to 1: hills. */
  const hash = (i, j) => { const n = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return n - Math.floor(n); };
  const hills = (x, y) => { let v = 0; for (const [k, a] of [[0.45, 0.6], [1.7, 0.4]]) { const X = x * k, Y = y * k, i = Math.floor(X), j = Math.floor(Y), u = X - i, w = Y - j; v += a * ((hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - w) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * w); } return v; };

  /** `look`: another radar's antenna and colours (BRIDGE); `square`: the picture fills the canvas, the scene gives `half` (NM from the middle to a side) and `at` (where the ship stands); `straight`: a ship never seen before has steered straight.
   *  @param {HTMLCanvasElement} canvas @param {() => object} scene own ship, wind, ships and settings now @param {number[][][]} shore rings, NM */
  function start(canvas, scene, shore, look = {}) {
    const { rpm: RPM, beam: BEAM, step: STEP, memory: MEMORY, land: LAND, square, straight, speed, echo, trail: tint } = { ...BRIDGE, ...look };
    const W = canvas.width, C = W / 2, ctx = canvas.getContext('2d'), img = ctx.createImageData(W, W), px = new Uint32Array(img.data.buffer);
    const back = Object.assign(document.createElement('canvas'), { width: W, height: W }).getContext('2d', { willReadFrequently: true });
    let R, cx, cy, first, of, bin, points, level, speck, spot = '';
    /** Every picture point belongs to one bearing and one range; the ship stands at (ax, ay), -1 to 1 from the middle. */
    function layout([ax, ay]) {
      spot = `${ax},${ay}`; cx = C * (1 + ax); cy = C * (1 + ay); R = Math.floor(square ? Math.hypot(Math.max(cx, W - cx), Math.max(cy, W - cy)) : C); level = new Float32Array(R); speck = new Float32Array(R);
      first = new Int32Array(SPOKES + 1); of = new Int16Array(W * W).fill(-1); bin = new Int16Array(W * W); let total = 0;
      for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { const dx = x + 0.5 - cx, dy = cy - y - 0.5, r = Math.hypot(dx, dy); if (r >= R) continue; const i = y * W + x, a = Math.floor(((Math.atan2(dx, dy) / CENTRE + 360) % 360) * 4) % SPOKES; of[i] = a; bin[i] = r; first[a + 1]++; total++; }
      for (let a = 0; a < SPOKES; a++) first[a + 1] += first[a];
      points = new Int32Array(total); const fill = first.slice(); for (let i = 0; i < W * W; i++) if (of[i] >= 0) points[fill[of[i]]++] = i;
    }
    layout([0, 0]);
    const past = new Map(), seen = new Map(); let trail = null, land = [], at = 0, dues = 0, last = 0, drawn = 0, shown = false;

    const rgb = (r, g, b) => (255 << 24 | b << 16 | g << 8 | r) >>> 0, BLACK = rgb(0, 0, 0);
    const ECHO = Array.from({ length: 41 }, (_, d) => (echo ? rgb(...echo(d)) : d < 7 ? rgb(12, 74 + d * 7, 22) : d < 13 ? rgb(70 + (d - 7) * 17, 135 + (d - 7) * 8, 26) : rgb(Math.min(250, 196 + (d - 13) * 5), Math.min(240, 190 + (d - 13) * 5), 44)));
    const TRAIL = Array.from({ length: 256 }, (_, a) => tint ? rgb(...tint(a)) : rgb(a * 0.10, a * 0.62, a * 0.60));

    /** Where every bearing crosses a coast, seen from the ship. */
    function coasts(o, range) {
      land = Array.from({ length: SPOKES }, () => []);
      for (const ring of shore) for (let i = 1; i < ring.length; i++) {
        const ax = ring[i - 1][0] - o.x, ay = ring[i - 1][1] - o.y, bx = ring[i][0] - o.x, by = ring[i][1] - o.y, A = Math.atan2(ax, ay) / CENTRE * 4, turn = ((Math.atan2(bx, by) / CENTRE * 4 - A + 2160) % SPOKES + SPOKES) % SPOKES - 720, cross = ax * by - ay * bx;
        const from = Math.min(A, A + turn), to = Math.max(A, A + turn);
        for (let k = Math.ceil(from - 0.5); k + 0.5 < to; k++) { const b = (k + 0.5) / 4 * CENTRE, sx = Math.sin(b), sy = Math.cos(b), den = sx * (by - ay) - sy * (bx - ax), r = cross / den; if (r > 0 && r < range) land[(k + SPOKES) % SPOKES].push(r); }
      }
      for (const l of land) l.sort((a, b) => a - b);
    }
    /** The trails: where each ship was, in true motion, laid out from old to new. */
    function trails(q) {
      const k = R / q.range; back.globalCompositeOperation = 'source-over'; back.fillStyle = '#000'; back.fillRect(0, 0, W, W);
      if (q.trail) for (const [id, list] of past) for (const p of list) {
        const age = q.now - p.t; if (age > q.trail || age < 0) continue; const dx = p.x - q.own.x, dy = p.y - q.own.y, r = Math.hypot(dx, dy); if (r > q.range || (id !== 'own' && !seen.get(id)?.ok)) continue;
        const v = Math.round((1 - age / q.trail * 0.72) * 255 * (0.8 + 0.2 * p.n)), wide = Math.max(4, r * k * BEAM * CENTRE * 1.5) * (0.8 + 0.35 * p.n); back.save(); back.translate(cx + dx * k, cy - dy * k); back.rotate(Math.atan2(dx, dy)); back.fillStyle = `rgb(${v},${v},${v})`; back.beginPath(); back.ellipse(0, 0, wide / 2, 2.6, 0, 0, 7); back.fill(); back.restore();
      }
      trail = back.getImageData(0, 0, W, W).data;
    }
    /** Remember where the ships are; a ship never seen before has steered straight. */
    function remember(q) {
      for (const t of [{ id: 'own', ...q.own }, ...q.ships]) {
        let l = past.get(t.id); const put = (m) => ({ t: q.now - m, n: Math.random(), x: t.x - t.kt * m / 60 * Math.sin(t.h * CENTRE), y: t.y - t.kt * m / 60 * Math.cos(t.h * CENTRE) });
        if (!l || l.at(-1).t > q.now) { l = []; for (let m = straight ? MEMORY : STEP; m > 0; m -= STEP) l.push(put(m)); past.set(t.id, l); }
        const z = l.at(-1), gap = q.now - z.t; if (gap < STEP) continue;
        const n = Math.min(40, Math.ceil(gap / STEP)); for (let i = 1; i <= n; i++) l.push({ t: z.t + gap * i / n, n: Math.random(), x: z.x + (t.x - z.x) * i / n, y: z.y + (t.y - z.y) * i / n });
        while (l[0].t < q.now - MEMORY - 1) l.shift();
      }
    }
    const strength = (t, r) => Math.min(56, t.db - 40 * Math.log10(Math.max(0.2, r) / 6));
    /** One bearing: every signal in it, then its picture points. */
    function spoke(a, q) {
      const k = R / q.range, b = (a + 0.5) / 4, sin = Math.sin(b * CENTRE), cos = Math.cos(b * CENTRE), floor = 13 - (q.gain - 50) * 0.22, up = Math.cos((b - q.wind.from) * CENTRE), sea = 15 + q.wind.kt * 0.9 + 3.5 * up, fresh = a % 3 === 0;
      // sea clutter weakens fast with range; SEA takes away most of it, and some of the ships close in
      for (let i = 0; i < R; i++) {
        const r = Math.max(0.12, (i + 0.5) / k), cut = q.sea * 0.42 * Math.max(0, 1 - Math.log10(r / 0.12) / 1.8); if (i % 2 === 0) { const n = 10 * Math.log10(-Math.log(Math.random() + 1e-9) + 1e-3); speck[i] = fresh ? n : speck[i] * 0.72 + n * 0.28 + 0.4; } else speck[i] = speck[i - 1];
        level[i] = 10 * Math.log10(10 ** ((sea - 27 * Math.log10(r)) / 10) + 1) + speck[i] - cut; if (r < 0.13) level[i] = 40;
      }
      const deep = pulse(q.range);
      for (const t of q.seenBy) {
        const off = ((b - t.b + 540) % 360) - 180, db = t.s - 24 * (off / BEAM) ** 2; if (db < floor - 4) continue;
        const long = (Math.abs(Math.cos((t.h - t.b) * CENTRE)) * t.len + 0.02 + deep) * k / 2 + 2.6, mid = t.r * k, cut = q.sea * 0.42 * Math.max(0, 1 - Math.log10(Math.max(0.12, t.r) / 0.12) / 1.8) * 0.5;
        for (let i = Math.max(0, Math.floor(mid - long)); i <= mid + long && i < R; i++) { const e = 1 - ((i - mid) / long) ** 2, v = db - cut + 6 * e - 5 + (Math.random() - 0.5) * 5; if (v > level[i]) level[i] = v; }
      }
      const l = land[a]; for (let j = 0; j < l.length; j += 2) {
        const r0 = l[j], r1 = Math.min(q.range, l[j + 1] ?? q.range); for (let i = Math.floor(r0 * k); i < r1 * k && i < R; i++) { const r = i / k, inl = r - r0, h = hills(q.own.x + r * sin, q.own.y + r * cos), v = LAND + 58 * h + 14 * Math.exp(-inl / 0.8) - 14 - inl * 0.5 - 14 * Math.log10(Math.max(3, r) / 12) + (Math.random() - 0.5) * 7; if (v > level[i]) level[i] = v; }
      }
      for (let n = first[a]; n < first[a + 1]; n++) { const i = points[n], d = level[bin[i]] - floor; px[i] = d > 0 ? ECHO[Math.min(40, d | 0)] : trail[i * 4] > 12 ? TRAIL[trail[i * 4]] : BLACK; }
    }
    function scan(n) {
      const q = scene(), a0 = q.at ?? [0, 0]; if (`${a0[0]},${a0[1]}` !== spot) { layout(a0); at = 0; trail = null; n = SPOKES; img.data.fill(0); } if (q.half) q.range = q.half * R / C; remember(q);
      q.seenBy = q.ships.map(t => { const dx = t.x - q.own.x, dy = t.y - q.own.y, r = Math.hypot(dx, dy), b = (Math.atan2(dx, dy) / CENTRE + 360) % 360; return { ...t, r, b, s: strength(t, r) + (Math.sin(t.id.length * 7 + drawn * 1.7 + t.x * 9) * 2.5) }; }).filter(t => t.r < (t.far ?? HORIZON));
      const near = new Set(q.seenBy.map(t => t.id)); for (const id of seen.keys()) if (!near.has(id)) seen.delete(id);
      if (!trail || at === 0) { trails(q); coasts(q.own, q.range); }
      for (let i = 0; i < n; i++) { if (at === 0 && i) { trails(q); coasts(q.own, q.range); } spoke(at, q); for (const t of q.seenBy) if (Math.floor(t.b * 4) === at || !seen.has(t.id)) seen.set(t.id, { dx: t.x - q.own.x, dy: t.y - q.own.y, h: t.h, kt: t.kt, ok: t.s > 13 }); at = (at + 1) % SPOKES; if (at === 0) drawn++; }
      // a ship that slipped over a bearing between two steps is still updated
      for (const t of q.seenBy) if (((at - Math.floor(t.b * 4) + SPOKES) % SPOKES) <= n) seen.set(t.id, { dx: t.x - q.own.x, dy: t.y - q.own.y, h: t.h, kt: t.kt, ok: t.s > 13 });
      ctx.putImageData(img, 0, 0);
    }
    /** The whole picture at once: after a change of range, gain or time. */
    const renew = () => { at = 0; trail = null; scan(SPOKES); };
    requestAnimationFrame(function loop(t) { if (!canvas.offsetParent) shown = false; else if (!shown) { shown = true; renew(); } else { dues = Math.min(SPOKES / 4, dues + (t - last) * RPM * speed() * SPOKES / 60000); const n = Math.floor(dues); if (n > 0) { dues -= n; scan(n); } } last = t; requestAnimationFrame(loop); });
    return { renew, seen, past };
  }
  return { start };
})();
