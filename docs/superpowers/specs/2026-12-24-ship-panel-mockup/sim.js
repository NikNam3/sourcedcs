'use strict';
// The simulated ship: time, events and what the panel's buttons do. Minutes of the day; places as in planner.js.
// An event is one line of the air plan: a launch and, later, its recovery. Each is a window with its own start and length.
const Sim = (() => {
  const s = {}; let nextId;
  const win = (id, kind, at, len) => ({ key: kind[0] + id, id, kind, at, len, want: at });
  const newEvent = (start) => { const id = nextId++; return { id, launch: win(id, 'launch', start, 15), recover: win(id, 'recover', start + 110, 20) }; };
  // GAP minutes lie between two windows: a new start jumps to the next free place, a longer window pushes the ones after it back.
  const from = (w) => w.s ?? w.at, end = (w) => Math.ceil(from(w) + w.len - 1e-6) + SHIP.GAP; // when the deck is free again
  const deckAt = () => Math.max(0, ...s.events.flatMap(e => [e.launch, e.recover]).filter(w => w.closed).map(w => Math.ceil(w.closed - 1e-6) + SHIP.GAP));
  const own = (w) => { const e = s.events.find(x => x.id === w.id); return w.kind === 'recover' && e?.launch.len && !e.launch.done ? end(e.launch) : 0; };
  function free(w, at, dir) {
    const rest = open().filter(o => o !== w && !(w.kind === 'launch' && o.kind === 'recover' && o.id === w.id));
    const first = Math.ceil(Math.max(s.now, own(w), deckAt()));
    for (;;) { if (at < first) return dir < 0 ? null : free(w, first, 1); const o = rest.find(x => at < end(x) && from(x) < at + Math.max(w.len, 1) + SHIP.GAP); if (!o) return at; at = dir > 0 ? end(o) : from(o) - Math.max(w.len, 1) - SHIP.GAP; }
  }
  // `want` is the time asked for, `at` the time it gets: pushed back by the windows before it, and back again when they go. One wanted as soon as possible goes first.
  const rank = (w) => (w.s !== undefined ? 0 : w.asap ? 1 : 2), inOrder = () => open().sort((a, b) => rank(a) - rank(b) || a.want - b.want || a.at - b.at);
  function push() { let c = deckAt(); for (const w of inOrder()) { if (w.s === undefined) { const t = Math.max(w.want, c); w.at = t < w.at ? Math.min(w.at, Math.max(t, Math.ceil(s.now))) : t; } c = Math.max(c, end(w)); } }
  /** A window set by hand stays where it was put: when that changes the order, the times the others have now become the ones asked for. */
  function put(w, at) { w.at = w.want = at; w.asap = false; const o = inOrder(); if (o.some((x, i) => i && x.at < o[i - 1].at)) for (const x of o) { x.want = x.at; x.asap = false; } }
  function reset() {
    nextId = 1; Object.assign(s, { now: 840, hand: null, run: null, kept: null, pose: { x: 5, y: 2, h: 90 }, ref: 270, segs: [], legs: [], info: {}, trail: [], fresh: true, wind: s.wind ?? { from: 245, kt: 10, gust: 0 } });
    s.events = [780, 870, 960, 1050].map(newEvent); s.events[0].launch.len = 0; push(); replan(); s.ref = s.legs[0]?.crs ?? s.ref; ESCORTS.reset(here(), s.ref); FLIGHTS.reset(s); DeckJets.reset();
  }
  const open = () => s.events.flatMap(e => [e.launch, e.recover]).filter(w => !w.done && w.len > 0);
  function here() { return (s.segs.length ? PL.at(s.segs, s.now) : null) ?? { ...s.pose, kt: 0, seg: null }; }
  /** By hand: the way from `p` onto the ordered course. `dir` L or R, else the short way round; `rud` degrees of rudder, 15 is the planner's own turn. */
  function handWay(p, { crs, kt, dir, rud = 15 }) {
    const d = ((crs - p.h + 540) % 360) - 180, k = dir ?? (d >= 0 ? 'R' : 'L'), r = SHIP.R * 15 / rud, a = Math.abs(d) < 0.5 ? 0 : PL.n360(k === 'R' ? crs - p.h : p.h - crs), nm = PL.rad(a) * r, m = nm / SHIP.TURN_KT * 60, kind = r === SHIP.R ? k : k + r;
    return [{ t0: s.now, t1: s.now + m, from: p, kind, nm, kt: SHIP.TURN_KT, rud }, { t0: s.now + m, t1: s.now + m + 900, from: PL.step(p, kind, nm), kind: 'S', nm: kt * 15, kt }].filter(x => x.t1 > x.t0);
  }
  function replan() {
    const a = here(); s.pose = { x: a.x, y: a.y, h: a.h };
    if (s.kept && !open().some(w => w.kind === 'recover' && w.at - s.now <= SHIP.LOCK)) s.kept = null;
    if (s.hand) {
      s.segs = handWay(s.pose, s.hand);
      s.info = {}; s.legs = [];
    } else {
      Object.assign(s, PL.plan({ now: s.now, pose: s.pose, windows: open(), wind: s.wind, run: s.run, kept: s.kept, axis: PL.n360(s.ref), deckAt: deckAt() }));
      if (s.run && !s.legs[0]?.on) s.run = null;
      if (s.bend) s.segs = s.bend(s.segs, s.legs); // the mockup's example route (winding.js)
    }
    s.version = (s.version ?? 0) + 1;
  }
  /** The leg the ship is on or goes to, the window that runs or comes next in it, and the phase now. */
  function current() {
    const ship = here(), leg = s.legs[0], x = leg?.times[0], w = x?.w;
    const phase = s.hand ? 'HAND' : w?.s !== undefined ? w.kind.toUpperCase() : s.run ? 'STEADY' : ship.seg && ship.seg.kind !== 'S' ? 'TURN' : leg ? 'TRANSIT' : 'LOITER';
    return { leg, win: w, time: w && s.info[w.key], phase, ship };
  }
  const finish = (w, at = s.now) => { w.done = true; w.closed = at; push(); };
  /** The course into the wind when nothing bends it: with no event the escorts already stand for it. */
  const ready = (wind) => PL.headings(wind)[0]?.crs ?? wind.from;
  function tick(mins) {
    for (let m = mins; m > 1e-9;) {
      const d = Math.min(m, 0.2); m -= d; s.now += d; const leg = s.legs[0];
      if (leg && !s.run && s.now >= leg.openAt) { s.run = { crs: leg.crs, kt: leg.kt, fitTo: leg.close, stack: leg.stack }; s.kept = null; replan(); }
      if (leg && !s.run && !s.kept && leg.times.some(x => x.w.kind === 'recover' && s.now >= x.s - SHIP.LOCK)) s.kept = { crs: leg.crs, kt: leg.kt, start: leg.start };
      if (s.run) {
        let ended = false;
        for (const { w } of s.legs[0].times) { const i = s.info[w.key]; if (w.s === undefined && s.now >= i.s) { w.s = i.s; push(); ended = true; } if (w.s !== undefined && s.now >= i.e) { finish(w, i.e); ended = true; } }
        if (ended) replan();
      }
      const c = current(); if (c.leg) { const x = ((c.leg.crs - s.ref + 540) % 360) - 180, l = (c.leg.openAt ?? 0) - s.now; s.ref += s.run || l < d ? x : x * d / l; }
      else if (!s.hand) { const x = ((ready(s.wind) - s.ref + 540) % 360) - 180; s.ref += Math.sign(x) * Math.min(Math.abs(x), 1.5 * d); }
      if (s.segs.length && s.now >= s.segs.at(-1).t1) replan();
      ESCORTS.tick(c.ship, s.ref, d); FLIGHTS.tick(s, c, d); DeckJets.tick(s, c, d);
      // the ship does not turn under a jet that has commenced: the window stays open for it
      const w = running(), busy = w?.kind === 'recover' && FLIGHTS.committed().length; if (busy && s.info[w.key].e - s.now < 1) { w.len += 2; push(); replan(); } else if (w && !busy && FLIGHTS.f.closing) { FLIGHTS.f.closing = false; finish(w); replan(); }
      const q = s.trail.at(-1); if (!q || Math.hypot(c.ship.x - q.x, c.ship.y - q.y) > 0.15) s.trail.push({ x: c.ship.x, y: c.ship.y }); if (s.trail.length > 600) s.trail.shift();
    }
  }
  const find = (key) => s.events.flatMap(e => [e.launch, e.recover]).find(w => w.key === key);
  function change(key, field, by) {
    const w = find(key); if (!w || w.done || (field === 'at' && w.s !== undefined)) return;
    if (field === 'at') { const at = free(w, w.at + by, by); if (at === null) return; put(w, at); }
    else { const was = w.len; w.len = Math.min(90, Math.max(w.s === undefined ? 0 : Math.ceil(s.now - w.s), w.len + by)); if (!was && w.len) put(w, free(w, w.at, 1)); push(); }
    const r = s.events.find(e => e.id === w.id).recover; if (w.kind === 'launch' && w.len && r.len && r.s === undefined && !r.done && r.at < end(w)) put(r, free(r, end(w), 1));
    push(); replan();
  }
  const running = () => open().find(w => w.s !== undefined);
  function closeNow() { const w = running(); if (w?.kind === 'recover' && FLIGHTS.committed().length) { FLIGHTS.f.closing = true; return; } if (w) { finish(w); replan(); } }
  function more() { const w = running(); if (w) change(w.key, 'len', 5); }
  function setHand(h) { if (h && !s.hand) { const w = running(); if (w) finish(w); s.run = s.kept = null; } s.hand = h; replan(); }
  const add = () => { const last = Math.max(s.now - 60, ...s.events.map(e => e.launch.at)); const e = newEvent(Math.ceil((last + 90) / 5) * 5); s.events.push(e); FLIGHTS.crew(e.id); put(e.launch, free(e.launch, e.launch.at, 1)); put(e.recover, free(e.recover, e.recover.at, 1)); replan(); };
  /** The deck is wanted as soon as the ship can: one window at the first time she can be ready. One of a kind at a time; an event emptied again gives its number back. */
  function callNow(kind) {
    const is = open().find(w => w.kind === kind && (w.asap || w.s !== undefined)); if (is) return is;
    let e = s.events.at(-1); if (!e || [e.launch, e.recover].some(w => w.len || w.done)) { e = newEvent(0); s.events.push(e); }
    e.launch.len = kind === 'launch' ? 15 : 0; e.recover.len = kind === 'recover' ? 20 : 0; if (kind === 'launch' && !FLIGHTS.f.jets.some(j => j.event === e.id)) FLIGHTS.crew(e.id);
    const w = e[kind]; w.at = w.want = Math.ceil(s.now); w.asap = true;
    for (let k = 0; k < 4; k++) { push(); replan(); const i = s.info[w.key]; if (!i || i.none || !(i.late >= 0.5)) break; w.want = Math.ceil(i.s); }
    return w;
  }
  const remove = (key) => { const w = find(key); if (w.s === undefined) w.len = 0; push(); replan(); };
  /** Undoes `remove`: the window as it was, at the time it was asked for. */
  const restore = (key, len) => { const w = find(key); if (!w || w.done || w.len) return; w.len = len; push(); replan(); };
  const list = () => s.events.flatMap(e => [e.launch, e.recover]).filter(w => w.len > 0 || w.done).sort((a, b) => from(a) - from(b));
  const setWind = (w) => { s.wind = w; replan(); };
  const setSouth = (lat) => { PL.setSouth(lat); replan(); };
  const locked = (w) => { const l = s.info[w.key]?.leg; return Boolean(l && l === s.legs[0] && (s.run || s.kept)); };
  reset();
  return { s, reset, tick, current, change, closeNow, more, setHand, add, callNow, remove, restore, handWay, setWind, setSouth, locked, here, list };
})();
const n3 = (x) => String(Math.round(x + 360) % 360 || 360).padStart(3, '0');
const hhmm = (t) => { const m = ((Math.round(t) % 1440) + 1440) % 1440; return String(Math.floor(m / 60)).padStart(2, '0') + String(m % 60).padStart(2, '0'); };
