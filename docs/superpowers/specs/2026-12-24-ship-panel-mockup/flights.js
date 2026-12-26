'use strict';
// The jets of the simulation: on deck, away, in the stack, on the approach, in the pattern, aboard. Places in NM as in planner.js, minutes, feet.
// PRIFLY and MARSHAL are played by the simulation until a button of theirs is pressed.
const FLIGHTS = (() => {
  const rad = PL.rad, f = { jets: [], cas: { launch: 3, recover: 3 }, deck: 'CLOSED', auto: { prifly: true, marshal: true }, delta: null, notBefore: 0, closing: false, traps: 0, bolters: 0 };
  const AWAY = { x: 55, y: 62 }, UP = ['STACK', 'APPROACH', 'PATTERN', 'BOLTER', 'INBOUND', 'SPIN', 'STBD', 'ASK'];
  let seed = 7, side = 0; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const SIDES = [101, 105, 304, 207, 412, 211, 300, 310, 401, 112, 405, 306, 203, 402, 315, 104, 206, 303, 411, 107, 312, 404, 201, 307];
  let ids = 0; // 1xx and 2xx are F-14, 3xx and 4xx F/A-18
  const jet = (event, state, more) => { const n = SIDES[side++ % SIDES.length]; return { id: ++ids, side: n, type: n < 300 ? 'F14' : 'FA18', said: null, event, state, fuel: 7.5 + rnd() * 2, x: 0, y: 0, alt: 0, ang: null, eat: null, btn: null, trail: [], ...more }; };
  const rel = (p, brg, r, right = 0) => ({ x: p.x + r * Math.sin(rad(brg)) + right * Math.cos(rad(brg)), y: p.y + r * Math.cos(rad(brg)) - right * Math.sin(rad(brg)) });
  const go = (j, t, kt, d) => { const dx = t.x - j.x, dy = t.y - j.y, q = Math.hypot(dx, dy), n = Math.min(q, kt * d / 60); if (q > 1e-6) { j.x += dx / q * n; j.y += dy / q * n; } return q - n; };
  const climb = (j, to, fpm, d) => { j.alt += Math.max(-fpm * d, Math.min(fpm * d, to - j.alt)); };
  /** One step down the approach, `r` NM from the touchdown point: closing speed and height wanted there (CV NATOPS 6.4.7). */
  const closing = (r) => r > 10 ? 235 : r > 6 ? 235 - (10 - r) * 21 : r > 3 ? 125 : 108;
  const slope = (r) => Math.max(0, r) * 6076 * Math.tan(rad(3.5)) + 60;
  function down(j, d) { j.r -= closing(j.r) * d / 60; const g = slope(j.r); if (g < 1200) j.want = g; else { j.want = 1200; } climb(j, j.want, g < 1200 ? 9000 : j.alt > 5000 ? 4000 : 2000, d); }
  const minutes = (ang) => { const j = { r: ang + 15, alt: ang * 1000 }; let t = 0; while (j.r > 0) { down(j, 0.1); t += 0.1; } return t; };

  function reset(s) {
    seed = 7; side = 0; Object.assign(f, { jets: [], deck: 'CLOSED', delta: null, notBefore: 0, closing: false, traps: 0, bolters: 0, last: -9, lastDown: -9 });
    for (let i = 0; i < 5; i++) f.jets.push(jet(1, 'INBOUND', { x: 48 + i * 5, y: 44 + i * 6, alt: 17000, fuel: 5.2 + rnd() * 1.6 }));
    for (const e of s.events) if (e.launch.len) crew(e.id);
  }
  function crew(id) { for (let i = 0; i < 4; i++) f.jets.push(jet(id, 'DECK')); }
  const nextRecovery = (s) => s.events.map(e => e.recover).filter(w => !w.done && w.len > 0 && s.info[w.key] && !s.info[w.key].none).sort((a, b) => s.info[a.key].s - s.info[b.key].s)[0];
  const stack = () => f.jets.filter(j => j.state === 'STACK').sort((a, b) => a.ang - b.ang);
  /** When the deck is ready for the first jet; null with no recovery ahead. */
  function ramp(s) { const w = nextRecovery(s); return w ? Math.max(s.info[w.key].s, f.notBefore) : null; }
  /** The approach time that fits each jet in the stack now, lowest first, a minute apart. */
  function fitting(s) {
    const t = ramp(s), out = new Map(); if (t === null) return out; const all = stack(); if (!all.length) return out;
    let c = Math.max(Math.ceil(t - minutes(all[0].ang)), Math.ceil(s.now + 0.5), Math.ceil(f.lastDown + 1)); for (const j of all) out.set(j, c++); return out;
  }
  /** A given time stands while it is within a minute of the one that fits. */
  const fits = (j, t) => j.eat !== null && t !== undefined && Math.abs(j.eat - t) <= 1;
  const give = (j, t) => { j.eat = t; if (stack().every(x => x.eat !== null)) f.delta = null; };
  function assign(j) { const used = new Set(stack().map(x => x.ang)); let a = f.cas.recover === 1 ? 2 : 6; while (used.has(a)) a++; j.ang = a; j.state = 'STACK'; j.est = false; j.btn = f.jets.filter(x => x.btn).length % 2 ? 'B' : 'A'; }
  /** A fuel report and when it came. */
  const report = (j, v) => { j.said = v; j.saidAt = f.now; };
  const commence = (s, j) => { f.lastDown = s.now; report(j, j.fuel); Object.assign(j, { com: s.now, state: 'APPROACH', r: j.ang + 15, side0: 1.2, dx: 1.2, dy: 0, trail: [], ph: rnd() * 6 }); };
  const setAngels = (j, n) => { j.ang = n; j.est = false; };
  function setDelta(s, n) {
    const t = ramp(s); f.delta = n; if (t !== null) f.notBefore = Math.ceil(Math.max(t, s.now)) + n;
    for (const j of f.jets) { if (j.state === 'STACK') j.eat = null; if (j.state === 'APPROACH' && j.alt > 7000) { const used = new Set(stack().map(x => x.ang)); let a = Math.floor(j.alt / 1000); if (a % 2 === 0) a--; while (used.has(a)) a += 2; j.ang = a; j.state = 'STACK'; j.eat = null; j.est = false; j.com = undefined; } }
  }
  /** The ramp time is PRIFLY's: the approach times given before no longer fit and Marshal gives new ones. */
  const setRamp = (t) => { f.notBefore = t; };
  const setDeck = (d) => { f.deck = d; };
  /** Launch III and recovery I or II do not go together (CV NATOPS 6.2, 6.3). */
  const caseOk = (what, n) => !((what === 'launch' ? n : f.cas.launch) === 3 && (what === 'recover' ? n : f.cas.recover) !== 3);
  function setCase(what, n) { if (!caseOk(what, n)) return; f.cas[what] = n; if (what === 'recover') for (const j of f.jets) if (j.state === 'STACK') { j.eat = null; j.ang = null; assign(j); } }

  // the visual pattern in the ship's frame: NM right of and ahead of the ship
  const VISUAL = [[-2.5, 0], [-1.4, -4], [0.1, -4], [0.1, 1.2], [-1.2, 1.4], [-1.2, -0.4], [-0.7, -1], [0, -0.8], [0, 0]], AGAIN = [[0, 0], [0.1, 1.5], [-1.2, 1.6], ...VISUAL.slice(5)], TEN = [[0, -10], ...VISUAL.slice(2)], BOLT = [[0, 0], [0.2, 4], [-2.2, 4.6], [-2.2, -4], [0, -5]];
  const enter = (j, state, path) => { j.direct = false; j.state = state; j.path = path; j.leg = 0; j.part = 0; };
  function along(j, ship, d) {
    let n = (j.leg >= j.path.length - 3 ? 125 : 230) * d / 60;
    for (;;) { const a = j.path[j.leg], b = j.path[j.leg + 1]; if (!b) return true; const q = Math.hypot(b[0] - a[0], b[1] - a[1]); if (j.part + n < q) { j.part += n; const k = j.part / q, p = rel(ship, ship.h, a[1] + (b[1] - a[1]) * k, a[0] + (b[0] - a[0]) * k); j.x = p.x; j.y = p.y; return false; } n -= q - j.part; j.part = 0; j.leg++; }
  }
  /** A jet that has just landed is in the landing area for CLEAR minutes: the deck is foul (CV NATOPS 6.5.3). */
  const CLEAR = 0.6, fouled = (now) => f.jets.some(j => j.state === 'ABOARD' && now - j.trapped < CLEAR);
  function atRamp(j) {
    const foul = f.deck !== 'READY' || fouled(f.now), miss = rnd() < 0.12 || (f.miss ?? 0) > 0; if (!foul && miss && f.miss) f.miss--;
    if (!foul && !miss) { j.state = 'ABOARD'; j.trapped = f.now; f.traps++; return; }
    f.bolters++; j.missed = foul ? 'WAVE OFF' : 'BOLTER'; j.again = (j.again ?? 0) + 1; if (f.cas.recover === 3) enter(j, 'BOLTER', BOLT); else enter(j, 'PATTERN', AGAIN);
  }
  function tick(s, c, d) {
    f.now = s.now; const { ship, phase } = c, fb = PL.n360((phase === 'RECOVER' || !c.leg ? ship.h : c.leg.crs) - 9), out = fb + 180, w = nextRecovery(s);
    if (f.auto.prifly) f.deck = phase === 'LAUNCH' ? (f.jets.some(j => j.state === 'DECK' && j.event === c.win?.id) ? 'LAUNCHING' : 'FOUL') : phase === 'RECOVER' ? 'READY' : 'CLOSED';
    else if ((f.deck === 'LAUNCHING' && phase !== 'LAUNCH') || (f.deck === 'READY' && phase !== 'RECOVER')) f.deck = 'CLOSED';
    if (phase !== 'RECOVER' && f.closing) f.closing = false;
    if (f.deck === 'LAUNCHING' && phase === 'LAUNCH' && s.now - f.last >= 1) { const j = f.jets.find(x => x.state === 'DECK' && !x.hold && x.event === c.win?.id); if (j) { f.last = s.now; Object.assign(j, { state: 'OUT', launched: s.now, x: ship.x, y: ship.y, alt: 100, h0: ship.h }); } }
    for (const j of f.jets) if (j.state === 'INBOUND' && j.checked) assign(j);
    if (f.auto.marshal) { const fit = fitting(s); for (const j of [...fit.keys()].reverse()) if (!fits(j, fit.get(j))) give(j, fit.get(j)); if (!fit.size && !w) for (const j of stack()) j.eat = null; }
    if (f.cas.recover === 1 && f.delta && s.now >= f.notBefore) f.delta = null;
    const low = stack()[0];
    for (const j of f.jets) {
      if (j.state === 'DECK' || j.state === 'ABOARD') { j.x = ship.x; j.y = ship.y; continue; }
      j.fuel = Math.max(0, j.fuel - (j.state === 'AWAY' || j.state === 'OUT' ? 0.035 : 0.05) * d);
      if (j.state === 'OUT' && f.depart) DEPARTURES.fly(s, j, c, d);
      else if (j.state === 'OUT') { const q = Math.hypot(j.x - ship.x, j.y - ship.y); if (q < 7) go(j, rel(j, j.h0, 20), 300, d); else if (go(j, AWAY, 420, d) < 2) j.state = 'AWAY'; climb(j, q < 7 ? 1500 : 17000, 4000, d); }
      else if (j.state === 'AWAY' && j.leave) { if (go(j, f.area ?? AWAY, 420, d) < 2) j.leave = false; climb(j, 24000, 3000, d); }
      else if (j.state === 'AWAY' && j.gone) go(j, AWAY, 380, d);
      else if (j.state === 'AWAY') { if (f.area) { j.turn = (j.turn ?? j.id * 1.7) - d * 1.3; go(j, { x: f.area.x + (j.id % 4 - 1.5) * 9 + 5 * Math.cos(j.turn), y: f.area.y + (j.id % 3 - 1) * 6 + 5 * Math.sin(j.turn) }, 400, d); } const r = s.events.find(e => e.id === j.event)?.recover, at = r && !r.done && r.len ? r.at : w ? s.info[w.key].s : null; if (at !== null && at - s.now < 34) j.state = 'INBOUND'; }
      else if (j.state === 'INBOUND') { go(j, rel(ship, out, 24), 400, d); climb(j, 14000, 3000, d); if (Math.hypot(j.x - ship.x, j.y - ship.y) < 50 && !j.checked) { j.checked = true; report(j, j.fuel); } }
      else if (j.state === 'STACK') {
        j.turn = (j.turn ?? rnd() * 6) + d; const a = j.turn / 6 * 2 * Math.PI, t = f.cas.recover === 1 ? rel(ship, ship.h, -2.2 * Math.cos(a), -2.4 + 2.2 * Math.sin(a)) : rel(ship, out, j.ang + 15 + 2.5 * Math.cos(a), 1.2 + 1.2 * Math.sin(a));
        if (go(j, t, j.est ? 330 : 400, d) < 1 && Math.abs(j.alt - j.ang * 1000) < 100 && !j.est) { j.est = true; j.held = s.now; j.mode ??= j.id % 4 ? 2 : 1; report(j, j.fuel); } climb(j, j.ang * 1000, 4000, d);
        if (f.closing || !w) continue;
        if (f.cas.recover === 1) { if (j === low && j.est && !f.jets.some(x => x.emerg && UP.includes(x.state)) && phase === 'RECOVER' && f.deck === 'READY' && s.now >= f.notBefore && s.now - f.lastDown >= 1) { f.lastDown = s.now; enter(j, 'PATTERN', VISUAL); } }
        else if (j.eat !== null && s.now >= j.eat && j.est) commence(s, j);
      } else if (j.state === 'APPROACH') {
        down(j, d); j.side0 *= Math.exp(-d * 1.2); j.ph += d * 4; const k = Math.min(1, Math.max(0, j.r) / 6);
        j.dx = j.side0 + Math.sin(j.ph) * [0.03, 0.12, 0.06][j.side % 3] * k; j.dy = Math.sin(j.ph * 1.3 + 1) * [60, 260, 120][j.side % 3] * k; const p = rel(ship, out, j.r, j.dx); j.x = p.x; j.y = p.y;
        if (j.r < 8) { j.trail.push([j.r, j.dx, j.alt + j.dy]); if (j.trail.length > 60) j.trail.shift(); }
        if (f.cas.recover === 2 && j.r <= 10) { enter(j, 'PATTERN', TEN); continue; }
        if (j.r <= 0) atRamp(j);
      } else if (j.state === 'PATTERN') { climb(j, j.leg > j.path.length - 5 ? 600 : 800, 4000, d); if (along(j, ship, d)) atRamp(j); }
      else if (j.state === 'BOLTER') { climb(j, 1200, 3000, d); if (along(j, { ...ship, h: fb }, d)) { j.state = 'APPROACH'; j.r = 5; j.side0 = 0; j.trail = []; } }
    }
    TOWER.tick(s, c, d); if (f.depart) DEPARTURES.tick(s, c, d); if (f.jets.length > 60) f.jets = f.jets.filter(j => j.state !== 'ABOARD');
  }
  /** On the way down or going round: the ship may not turn under these. */
  const committed = () => f.jets.filter(j => ['APPROACH', 'PATTERN', 'BOLTER'].includes(j.state));
  const airborne = () => f.jets.filter(j => UP.includes(j.state));
  return { f, move: { rel, go, climb, enter }, VISUAL, CLEAR, fouled, commence, fits, report, setAngels, reset, crew, tick, ramp, fitting, give, assign, setDelta, setRamp, setDeck, setCase, caseOk, stack, committed, airborne, nextRecovery, slope, closing, BOLT };
})();
