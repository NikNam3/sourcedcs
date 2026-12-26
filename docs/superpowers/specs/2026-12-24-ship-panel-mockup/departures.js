'use strict';
// Aircraft on their way out in the simulation, and what their pilots report (CV NATOPS 5.13, NAVEDTRA 14342 11-D). Only while f.depart is set; without it flights.js sends them off by itself.
// What the pilot flies (j.fly) and what the controller has recorded (j.rad, j.fl, j.rep, j.offer) are two things: a report counts when it is recorded.
const DEPARTURES = (() => {
  const F = FLIGHTS, f = F.f, { rel, go, climb } = F.move, OFFSET = { 1: -40, 2: -20, 3: 0, 4: 20 }, LEVELS = [220, 210, 200, 190], TOPS = [12000, 99000, 14000, 99000, 99000, 13000];
  const turn = (a, b) => ((b - a + 540) % 360) - 180, spoken = (ft) => (ft / 1000).toFixed(1).replace('.0', '');
  f.radio = []; f.drr = null; f.tankers = []; f.auto.departure = true;
  const say = (s, side, text) => { f.radio.push({ t: s.now, side, text }); if (f.radio.length > 40) f.radio.shift(); };
  const drr = (c) => f.drr ?? (c.leg ? Math.round(c.leg.crs) : null);
  /** The radial of a squadron (its hundred) from the reference radial. */
  const radial = (j, c) => j.rad ?? (drr(c) === null ? null : PL.n360(drr(c) + (OFFSET[Math.floor(j.side / 100)] ?? 0)));
  /** Case I: the air officer has it by eye until it leaves the control zone, 5 NM (CV NATOPS 4.1.3, 5.13); the radio is departure's from the start (5.13.2.1), so nobody clicks. */
  const boss = (j) => j.state === 'OUT' && j.cas === 1 && !j.fly?.left;
  const mine = () => f.jets.filter(j => j.state === 'OUT' && !j.handed && !boss(j));
  /** The highest of the four levels nobody has on this radial (5.13.3.6). */
  const taken = (j) => new Set(mine().filter(x => x !== j && x.rad === j.rad && x.fl).map(x => x.fl)), level = (j) => { const t = taken(j); return LEVELS.find(l => !t.has(l)) ?? null; };
  function report(s, j, key, text) { const w = j.fly; if (w[key]) return; w[key] = s.now; say(s, j.side, text); }
  function fly(s, j, c, d) {
    const { ship } = c, w = j.fly ??= { top: TOPS[j.id % TOPS.length], n: 0 }; j.rad ??= f.cas.launch === 1 ? null : radial(j, c); j.cas ??= f.cas.launch;
    const r = Math.hypot(j.x - ship.x, j.y - ship.y), brg = PL.n360(Math.atan2(j.x - ship.x, j.y - ship.y) * 180 / Math.PI), clear = j.cas < 3 || j.alt >= w.top, inCloud = !clear && w.top > 90000;
    if (r >= 5) w.left ??= s.now;
    if (j.cas > 1) report(s, j, 'air', 'airborne');
    if (j.cas === 3 && j.alt >= 2500) report(s, j, 'two', 'passing two point five');
    if (r < 7 && !w.arc) go(j, rel(j, j.h0, 20), 300, d);
    else if (j.rad === null) go(j, rel(ship, brg, r + 20), 380, d);
    else { const x = turn(brg, j.rad); if (!w.arc && Math.abs(x) > 4) report(s, j, 'arc', 'arcing'); w.arc ??= s.now; if (!w.out && Math.abs(x) > 2.5) go(j, rel(ship, brg + Math.sign(x) * Math.min(Math.abs(x), 14), 10), 300, d); else { report(s, j, 'out', 'established outbound'); go(j, rel(ship, j.rad, r + 20), clear ? 400 : 300, d); } }
    const want = j.cas < 3 && r < 7 ? 500 : inCloud ? (j.fl ? j.fl * 100 : 18000) : Math.min(w.top, 20000) + 1000; climb(j, want, 3600, d);
    if (j.cas === 3) { if (inCloud && j.alt >= 17990) report(s, j, 'pop', 'popeye, angels eighteen'); if (clear) report(s, j, 'on', `on top, angels ${Math.round(w.top / 1000)}`); }
    if (r > 24 && Math.abs(j.alt - want) < 50 && (!inCloud || j.fl)) { if (j.cas > 1) report(s, j, 'kilo', 'kilo'); else w.kilo ??= s.now; } // no standard reports in Case I (14342 11-D-5)
    if (f.auto.departure) { const late = (k) => w[k] && s.now - w[k] > 0.15; if (late('pop') && !j.fl) { j.rep = 'POPEYE'; j.fl = level(j); } if (late('on') && !j.rep) j.rep = 'ON TOP'; if (late('kilo')) { j.rep = 'KILO'; if (!j.offer && s.now - w.kilo > 0.6) offer(s, j, 'FACSFAC'); } }
    if (j.offer && s.now - j.offered > 0.25) { say(s, j.side, j.offer === 'FACSFAC' ? 'switching FACSFAC' : 'switching Marshal'); j.handed = true; Object.assign(j, j.offer === 'MARSHAL' ? { state: 'INBOUND', checked: false } : { state: 'AWAY', leave: true }); }
  }
  function offer(s, j, to) { j.offer = to; j.offered = s.now; }
  /** Words for one aircraft: `[word, value, off]`. */
  const words = (j) => j.state !== 'OUT' ? [] : [...(j.cas === 3 ? [['POPEYE', 'POPEYE'], ['ON TOP', 'ON TOP']] : []), ['KILO', 'KILO'], ...(j.rad === null ? [] : [['RADIAL', 'RADIAL']]), ['TO FACSFAC', 'FACSFAC'], ['TO MARSHAL', 'MARSHAL']];
  function tell(s, j, w) { if (w === 'FACSFAC' || w === 'MARSHAL') offer(s, j, w); else { j.rep = w; if (w === 'ON TOP') j.fl = null; } }
  // the recovery tanker: a left-hand circle within 5 NM of the ship (6.10.1.1)
  function start() { f.tankers = [{ side: 703, type: 'S3B', st: 14, give: 8, time: Sim.s.now, alt: 2.5, to: null, a: 0, x: 0, y: 0 }]; }
  const low = () => F.airborne().filter(j => j.said !== null).sort((a, b) => a.said - b.said).slice(0, 4);
  function tick(s, c, d) {
    for (const t of f.tankers) {
      t.a -= 240 / 60 / 4.5 * d; Object.assign(t, rel(c.ship, c.ship.h, 4.5 * Math.sin(t.a), 4.5 * Math.cos(t.a))); const j = f.jets.find(x => x.id === t.to);
      if (!j || !F.airborne().includes(j)) { t.to = null; t.since = null; continue; } t.since ??= s.now;
      if (s.now - t.since > 3 && t.give >= 2) { j.fuel += 2; j.said = Math.round(j.fuel * 10) / 10; say(s, t.side, `${j.side} complete, two point zero, give ${spoken(1000 * (t.give - 2))}`); t.st -= 2; if (f.auto.departure) { t.give -= 2; t.time = s.now; } t.to = null; t.since = null; }
    }
  }
  return { fly, tick, words, tell, start, low, level, taken, radial, drr, mine, boss, LEVELS, OFFSET };
})();
