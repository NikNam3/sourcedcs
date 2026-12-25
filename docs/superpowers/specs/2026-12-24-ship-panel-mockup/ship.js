'use strict';
// The SHIP panel, for the bridge, by its four jobs: the deck's times, the wind over it, the steering, the ships around.
// One window is picked, the next one when none is: its times are set in the line under the hours, and the wind it will have stands beside the wind now.
const Ship = (() => {
  const $ = (id) => document.getElementById(id), s = Sim.s, html = {}, put = (id, h) => { if (html[id] !== h) $(id).innerHTML = html[id] = h; }, DASH = '\u2013', CROSS = 7; let sure = null, timer = 0, picked = null, gone = null;
  const DECK = { LAUNCH: 'LAUNCH', RECOVER: 'RECOVERY' }, OPEN = (p) => p === 'LAUNCH' || p === 'RECOVER';
  const clock = (m) => { m = Math.max(0, Math.ceil(m)); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
  const ask = (k) => { sure = k; clearTimeout(timer); timer = setTimeout(() => { sure = null; Sim.paint(); }, 4000); }, said = () => { sure = null; clearTimeout(timer); };
  const todo = () => Sim.list().filter(w => !w.done), find = (k) => Sim.list().find(w => w.key === k), shown = () => (gone ? null : todo().find(w => w.key === picked) ?? todo()[0]), pickUp = (k) => { picked = k; gone = null; };
  const waiting = (w) => w.kind === 'recover' && FLIGHTS.nextRecovery(s)?.key === w.key ? FLIGHTS.stack().length : 0;

  /** The wind a window will have on its course and speed, or null without one. */
  const windAt = (w) => { const l = s.info[w.key]?.leg; return l ? PL.wod(l.crs, l.kt, s.wind) : null; }, short = (v) => v.along < SHIP.WMIN - 0.5, across = (v) => Math.abs(v.cross) > CROSS + 0.05;
  const down = (v) => (v ? `${v.along < 0 ? '-' : ''}${Math.round(Math.abs(v.along))}` : DASH), side = (v) => { const x = v && Math.round(Math.abs(v.cross)); return v ? `${x}${x ? v.cross > 0 ? 'R' : 'L' : ''}` : DASH; };
  /** What keeps a window from being as asked, in one word. */
  function trouble(w) {
    const i = s.info[w.key], v = windAt(w); if (s.hand) return w.at - s.now < 30 ? 'BY HAND' : ''; if (w.s === undefined && !i) return ''; if (i?.none) return 'NO TRACK'; if (i?.late >= 0.5) return `LATE ${Math.ceil(i.late)}`; if (i?.cut >= 0.5) return `SHORT ${Math.ceil(i.cut)}`;
    if (v && (short(v) || across(v))) return 'WIND'; return w === todo()[0] && stations(w).late ? 'STATIONS' : '';
  }
  /** The ships around: minutes until all are in place, and whether that is after the deck opens. */
  function stations(w) { const mins = ESCORTS.state().mins, i = w && s.info[w.key]; return { mins, late: mins > 0 && Boolean(i?.s) && mins > Math.max(0, i.s - s.now) }; }

  const get = (k, v, cls = '', tip = '') => `<div class="rd" title="${tip}"><i>${k}</i><b class="${cls}">${v}</b></div>`, keys = (a, list, v) => list.map(([t, x, off]) => `<button data-a="${a}" data-v="${x}" class="${x === v ? 'on' : ''}" ${off ? 'disabled' : ''}>${t}</button>`).join('');

  function steering(c) {
    const { ship } = c, h = s.hand, g = ship.seg, q = s.segs.find(x => x.kind !== 'S' && x.t0 > s.now), crs = h ? h.crs : g ? g.kind === 'S' ? g.from.h : PL.step(g.from, g.kind, g.nm).h : ship.h, [m, left] = h ? edge() : [];
    const set = (k, a, v) => (h ? `<div class="rd"><i>${k}</i><button data-a="${a}">${v}</button></div>` : get(k, v));
    put('scomp', ShipGauges.compass(ship.h, crs) + `<text class="cap" x="160" y="82" text-anchor="middle">HEADING</text><text class="val" x="160" y="104" text-anchor="middle">${n3(ship.h)}</text>`);
    put('ssteer', `<div class="rds">${set('ORD CRS', 'crs', n3(crs))}${set('ORD SPD', 'kt', Math.round(h ? h.kt : ship.kt))}${get('SPD', Math.round(ship.kt))}${h ? get('EDGE', left, m < 15 ? 'warn' : '', 'Until the ship leaves her area') : get('NEXT TURN', q ? `${hhmm(q.t0)} ${q.kind} ${n3(PL.step(q.from, q.kind, q.nm).h)}` : DASH)}</div>`
      + `<div class="keys two">${keys('steer', [['PLAN', 'PLAN'], [sure === 'hand' ? 'DECK OPEN' : 'MANUAL', 'HAND']], h ? 'HAND' : 'PLAN').replace('data-v="HAND" class="', `data-v="HAND" class="${sure === 'hand' ? 'ask ' : ''}`)}</div>`);
  }
  /** By hand: minutes until she leaves the area she must stay in. */
  function edge() { let m = 0; if (!PL.inSea(Sim.here())) return [0, 'OUTSIDE']; while (m < 240 && PL.inSea(PL.at(s.segs, s.now + m))) m++; return [m, m < 240 ? clock(m) : DASH]; }
  function wind(c, w) {
    if (w?.s !== undefined) w = todo().find(x => x.s === undefined); // the running one is what NOW shows
    const now = PL.wod(c.ship.h, c.ship.kt, s.wind), then = w ? windAt(w) : null, open = OPEN(c.phase), g = s.wind, td = (v, bad) => `<td class="${bad ? 'warn' : ''}">${v}</td>`;
    put('sring', ShipGauges.ring(c.ship, g, CROSS));
    put('swind', `<table><thead><tr><th></th><th>NOW</th><th>${w ? ShipTimeline.label(w) : ''}</th><th>LIM</th></tr></thead><tbody><tr title="Along the angled deck, knots"><th scope="row">HW</th>${td(down(now), open && short(now))}${td(down(then), then && short(then))}<td>${SHIP.WMIN}</td></tr><tr title="Across the angled deck, knots"><th scope="row">XW</th>${td(side(now), open && across(now))}${td(side(then), then && across(then))}<td>${CROSS}</td></tr></tbody></table>${get('TRUE WIND', `${n3(g.from)}/${g.kt}${g.gust ? `G${g.kt + g.gust}` : ''}`)}`);
  }
  /** Ships in a lane, once the deck is open or about to be. */
  const inLane = (c) => (OPEN(c.phase) || (todo()[0] && (s.info[todo()[0].key]?.s ?? 1e9) - s.now < 40) ? DeckLanes.blocked(c.ship, OPEN(c.phase)) : []);
  /** One block for each ship: green on its station, yellow with the minutes to it, red in the way of an open deck. */
  function formation(c) {
    const g = ESCORTS.state(), bad = inLane(c);
    put('sform', `<div class="st">${ESCORTS.list().map((e) => { const m = e.off < 0.4 ? 0 : Math.ceil(e.off / 14 * 60), r = bad.some(b => b.type === e.type && b.x === e.x && b.y === e.y); return `<div><u class="${r && OPEN(c.phase) ? 'red' : r || m ? 'yel' : ''}">${m || ''}</u><i>${e.type}</i><b>${n3(e.brg)} ${e.r.toFixed(1)}</b></div>`; }).join('')}</div>`
      + `<div class="keys two">${keys('form', [['FLIGHT OPS', 'OPS'], ['COLUMN', 'COLUMN']], g.name)}</div><div class="kl"><i>PLANE GUARD</i><div class="keys two">${keys('guard', [['OFF', 'false'], ['ON', 'true']], String(g.guard))}</div></div>`);
  }
  function deck(c, w) {
    put('sdeck', `<h3>FLIGHT DECK</h3><b class="${OPEN(c.phase) ? 'open' : ''}">${DECK[c.phase] ?? 'CLOSED'}</b><span></span><i title="As soon as the ship can">ASAP</i><div class="keys">${keys('now', [['LAUNCH', 'launch'], ['RECOVER', 'recover']].map(([t, k]) => [t, k, s.hand || todo().some(x => x.kind === k && x.s !== undefined)]), todo().find(x => x.asap && x.s === undefined)?.kind)}</div><div class="keys"><button data-a="add" title="A launch and its recovery">ADD EVENT</button></div>`);
    ShipTimeline.draw(w?.key ?? null, trouble); if (gone) return put('swin', `<h3>${gone.name}</h3><b>${gone.len ? 'REMOVED' : 'CLOSED'}</b><span></span>${gone.len ? '<div class="keys"><button data-a="restore">RESTORE</button></div>' : ''}`); if (!w) return put('swin', '');
    const on = w.s !== undefined, i = s.info[w.key], a = w.s ?? w.at, fixed = on || (i?.leg && Sim.locked(w)), key = (k, act, v, off) => `<div class="rd"><i>${k}</i><button data-a="${act}" ${off ? 'disabled' : ''}>${v}</button></div>`;
    put('swin', `<h3>${w.kind === 'launch' ? 'LAUNCH' : 'RECOVERY'} ${w.id}</h3>${key('START', 'at', hhmm(a), on)}${key('MIN', 'len', Math.round(w.len))}${get('END', hhmm(a + w.len))}${get('BRC', i?.leg ? `${n3(i.leg.crs)}${fixed ? '' : '?'}` : DASH, '', fixed ? 'Fixed' : 'May still change')}${get(on ? 'TIME LEFT' : 'TIME TO GO', clock(on ? (i?.e ?? a + w.len) - s.now : (i?.s ?? a) - s.now))}<span></span><div class="keys"><button data-a="x" class="${sure === w.key ? 'ask' : ''}">${sure === w.key ? `${waiting(w)} WAITING` : on ? 'CLOSE' : 'REMOVE'}</button></div>`);
  }
  /** What is wrong, soonest first; a press on a window's alarm picks the window. */
  function alarms(c) {
    const out = [], now = PL.wod(c.ship.h, c.ship.kt, s.wind); if (OPEN(c.phase) && (short(now) || across(now))) out.push(['', 'WIND OUT OF LIMITS', 1]); for (const e of inLane(c)) out.push(['', OPEN(c.phase) ? `${e.type} IN LANE ${n3(e.b)} ${e.nm.toFixed(1)}` : `${e.type} STATION IN LANE ${n3(e.brg)} ${e.r.toFixed(1)}`, OPEN(c.phase)]);
    if (s.hand) { const [m, left] = edge(); if (m < 15) out.push(['', `AREA EDGE ${left}`, 1]); } else { const l = c.leg; if (l?.on && l.mustTurn - s.now < 10 && FLIGHTS.airborne().length) out.push(['', `MUST TURN ${hhmm(l.mustTurn)}`, 1]); }
    for (const w of todo()) { const t = trouble(w); if (t) out.push([w.key, `${w.kind === 'launch' ? 'LAUNCH' : 'RECOVERY'} ${w.id} ${{ WIND: 'WIND OUT OF LIMITS', STATIONS: `STATIONS ${clock(stations(w).mins)}`, 'BY HAND': 'MANUAL STEERING' }[t] ?? t}`, 0]); }
    put('salarm', `<h3>ALARM SUMMARY</h3><div>${out.slice(0, 6).map(([k, t, red]) => `<button data-a="pick" data-v="${k}" class="${red ? 'red' : 'yel'}">${t}</button>`).join('')}</div>`);
  }
  function draw(c) { const w = shown(); steering(c); wind(c, w ?? todo()[0]); formation(c); deck(c, w); alarms(c); }

  const time = (t) => { const v = Math.floor(+t / 100) * 60 + (+t % 100); return v + Math.round((s.now - v) / 1440) * 1440; }, done = (fn) => (v) => { fn(v); Sim.paint(); };
  function remove(w) { if (waiting(w) && sure !== w.key) return ask(w.key); said(); picked = null; const on = w.s !== undefined, len = w.len; if (on) Sim.closeNow(); else Sim.remove(w.key); if (on && !w.done) return; // a jet on the approach keeps the deck open
    // the line stays on what went, so that a second press never takes the next window
    const g = gone = { key: w.key, len: on ? 0 : len, name: `${w.kind === 'launch' ? 'LAUNCH' : 'RECOVERY'} ${w.id}` }; setTimeout(() => { if (gone === g) { gone = null; Sim.paint(); } }, 10000);
  }
  function steer(v) { if (v === 'PLAN') { said(); if (s.hand) Sim.setHand(null); return; } if (s.hand) return; if (OPEN(Sim.current().phase) && sure !== 'hand') return ask('hand'); said(); const a = Sim.here(); Sim.setHand({ crs: +n3(a.h), kt: Math.max(5, Math.round(a.kt)) }); }
  ShipTimeline.listen((key, dragged) => { pickUp(key === picked && !dragged ? null : key); });
  $('ship').addEventListener('pointerdown', (e) => { const b = e.target.closest('button'); if (b && !b.disabled) { e.preventDefault(); act(b); } });
  $('ship').addEventListener('keydown', (e) => { const b = e.target.closest('button'); if (b && !b.disabled && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); act(b); } });
  function act(b) {
    const { a, v } = b.dataset, w = shown(), k = w?.key;
    if (a === 'at') Popup.show(b, { label: 'Start', input: true, choices: [-10, -5, 5, 10, 20].map(n => [`${n > 0 ? '+' : ''}${n}`, w.at + n, w.at + n < s.now]), ok: (t) => /^([01]\d|2[0-3])[0-5]\d$/.test(t) && time(t) >= s.now, read: time, pick: done((x) => { picked = k; if (+x !== w.at) Sim.change(k, 'at', +x - w.at); }) });
    if (a === 'len') Popup.show(b, { label: 'Minutes', input: true, choices: [10, 15, 20, 25, 30, 40].map(n => [n, n, w.s !== undefined && n < s.now - w.s]), on: w.len, ok: (t) => /^\d{1,2}$/.test(t) && +t >= 1 && +t <= 90, pick: done((x) => Sim.change(k, 'len', +x - w.len)) });
    if (a === 'crs') Popup.show(b, { label: 'Course', input: true, choices: [], ok: (t) => /^\d{1,3}$/.test(t) && +t >= 1 && +t <= 360, pick: done((x) => Sim.setHand({ ...s.hand, crs: +x })) });
    if (a === 'kt') Popup.show(b, { label: 'Knots', input: true, choices: [10, 15, 20, 25, 30].map(n => [n, n]), on: s.hand.kt, ok: (t) => /^\d{1,2}$/.test(t) && +t >= 5 && +t <= 30, pick: done((x) => Sim.setHand({ ...s.hand, kt: +x })) });
    if (a === 'pick' && v) pickUp(v); if (a === 'restore') { Sim.restore(gone.key, gone.len); pickUp(gone.key); } if (a === 'x') remove(w); if (a === 'form') ESCORTS.form(v); if (a === 'guard') ESCORTS.guard(v === 'true'); if (a === 'steer') steer(v); if (a === 'now') pickUp(Sim.callNow(v).key); if (a === 'add') { gone = null; Sim.add(); } Sim.paint();
  }
  return { draw };
})();
