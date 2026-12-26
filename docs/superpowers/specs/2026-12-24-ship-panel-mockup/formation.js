'use strict';
// The FORMATION panel, for the screen commander: which formation, each ship's station, a single ship moved, the plane guard. A station is set first and holds once accepted; the ships steer for it by themselves.
const Formation = (() => {
  const $ = (id) => document.getElementById(id), s = Sim.s, html = {}, put = (id, h) => { if (html[id] !== h) $(id).innerHTML = html[id] = h; }, { DASH, open, clock } = DeckWind, IN = 0.4, brg = (dx, dy) => PL.n360(Math.atan2(dx, dy) * 180 / Math.PI); let pick = null, draft = null;
  const axis = () => PL.n360(s.ref), list = () => ESCORTS.list(), apart = (a, b) => { const p = (q) => [q[1] * Math.sin(PL.rad(q[0])), q[1] * Math.cos(PL.rad(q[0]))], [x, y] = p(a), [u, v] = p(b); return Math.hypot(x - u, y - v); };
  /** Why a station cannot be given, or ''; the plane guard's place is the one close to the carrier. */
  function refused(i, st) { if (st[1] < 1) return 'UNDER 1 NM FROM CVN'; const o = list().find((e, k) => k !== i && e.r >= 1 && apart(st, [axis() + e.brg, e.r]) < 1); return o ? `UNDER 1 NM FROM ${o.name}` : ''; }
  const inLane = (st) => { const e = { b: st[0] - axis(), r: st[1] }, on = (a, far) => e.r < far + 1 && Math.cos(PL.rad(e.b - a)) > 0 && Math.abs(e.r * Math.sin(PL.rad(e.b - a))) < DeckLanes.CLEAR; return e.r > 1 && (on(0, DeckLanes.AHEAD) || on(DeckLanes.FINAL, DeckLanes.ASTERN)); };
  const keys = (a, l, v) => l.map(([t, x, tip]) => `<button data-a="${a}" data-v="${x}" title="${tip ?? ''}" class="${x === v ? 'on' : ''}">${t}</button>`).join('');
  function draw(c) {
    const g = ESCORTS.state(), cv = c.ship, up = open(c.phase), bad = DeckLanes.blocked(cv, up), rows = list().map((e, i) => { const dx = e.x - cv.x, dy = e.y - cv.y; return { ...e, b: brg(dx, dy), nm: Math.hypot(dx, dy), st: [PL.n360(axis() + e.brg), e.r], away: e.off >= IN, lane: bad.some(q => q.name === e.name), guard: g.guard === i }; });
    const no = draft && refused(draft.i, draft.st); Moboard.draw(cv, axis(), rows, pick, draft && { ...draft, bad: Boolean(no) });
    put('fform', `<h3>FORMATION</h3><div class="keys two">${keys('form', [['FLIGHT OPS', 'OPS'], ['COLUMN', 'COLUMN']], g.own ? '' : g.name)}</div>`);
    put('flist', `<table><thead><tr><th>SHIP</th><th title="Ordered station from the carrier, true">STATION</th><th title="Distance from it, NM">OFF</th><th title="Until she is there">TIME</th></tr></thead><tbody>${rows.map((q, i) => `<tr data-i="${i}" class="${pick === i ? 'pk' : ''}"><th scope="row"><button data-a="pick" data-v="${i}">${q.name}</button></th><td>${n3(q.st[0])} ${q.st[1].toFixed(1)}</td><td>${q.away ? q.off.toFixed(1) : DASH}</td><td><u class="${q.lane && up ? 'red' : q.lane || q.away ? 'yel' : ''}">${q.lane ? 'LANE' : q.away ? clock(q.off / 14 * 60) : 'IN'}</u>${q.guard ? '<em title="Plane guard">PG</em>' : ''}</td></tr>`).join('')}</tbody></table>`);
    const q = rows[pick], st = draft?.st ?? q?.st, far = q && (draft ? apart(st, [q.b, q.nm]) : q.off);
    put('fone', q ? `<h3>${q.name}</h3><div class="rds"><div class="rd"><i>BEARING</i><button data-a="b?">${n3(st[0])}</button></div><div class="rd"><i>RANGE</i><button data-a="r?">${st[1].toFixed(1)}</button></div><div class="rd"><i>TIME</i><b>${far < IN ? 'IN' : clock(far / 14 * 60)}</b></div><div class="rd"><i>PLANE GUARD</i><div class="keys">${keys('guard', [['OFF', 'off'], ['ON', 'on']], q.guard ? 'on' : 'off')}</div></div></div><p>${no ? `<span class="red">${no}</span>` : draft && inLane(st) ? '<span class="yel">IN LANE</span>' : ''}</p><div class="keys two"><button data-a="cancel" ${draft ? '' : 'disabled'}>CANCEL</button><button data-a="accept" class="${draft && !no ? 'go' : ''}" ${draft && !no ? '' : 'disabled'}>ACCEPT</button></div>` : '<h3>SHIP</h3><p class="none">NONE SELECTED</p>');
    const w = Sim.list().find(x => !x.done), i = w && s.info[w.key], late = !up && g.mins > 0 && i?.s && g.mins > i.s - s.now, side = (e) => (Math.cos(PL.rad(up ? e.b - axis() : e.brg)) > 0 ? 'LAUNCH' : 'LANDING'), out = [...['LAUNCH', 'LANDING'].map(k => [k, bad.filter(e => side(e) === k)]).filter(x => x[1].length).map(([k, l]) => [`${l.length > 2 ? `${l.length} SHIPS` : l.map(e => e.name).join(', ')} IN ${k} LANE`, up]), ...(late ? [[`NOT FORMED BY ${hhmm(i.s)}`, false]] : [])];
    put('falarm', `<h3>ALARM SUMMARY</h3><div>${out.slice(0, 4).map(([t, red]) => `<span class="${red ? 'red' : 'yel'}">${t}</span>`).join('')}</div>`);
  }
  const take = (i) => { if (i !== pick) draft = null; pick = i; }, set = (st) => { draft = { i: pick, st }; };
  Moboard.listen((i) => { take(i); Sim.paint(); }, (i, b, r) => { draft = { i, st: [Math.round(b), Math.round(r * 10) / 10] }; Sim.paint(); });
  function act(b) {
    const { a, v } = b.dataset, e = list()[pick], st = draft?.st ?? (e && [PL.n360(axis() + e.brg), e.r]), ask = (label, ok, f) => Popup.show(b, { label, input: true, choices: [], ok, pick: (x) => { set(f(+x)); Sim.paint(); } });
    if (a === 'pick') take(+v); if (a === 'form') { draft = null; ESCORTS.form(v); } if (a === 'guard') { draft = null; if (v === 'on') ESCORTS.guard(pick); else if (ESCORTS.state().guard === pick) ESCORTS.guard(-1); }
    if (a === 'b?') return ask('Bearing, true', (t) => /^\d{1,3}$/.test(t) && +t >= 1 && +t <= 360, (x) => [x % 360, st[1]]); if (a === 'r?') return ask('Range, NM', (t) => /^\d{1,2}(\.\d)?$/.test(t) && +t >= 1 && +t <= 10, (x) => [st[0], x]);
    if (a === 'cancel') draft = null; if (a === 'accept' && draft) { ESCORTS.place(draft.i, draft.st[0] - axis(), draft.st[1]); draft = null; } Sim.paint();
  }
  const press = (e) => { const b = e.target.closest('button') ?? e.target.closest('tr[data-i]')?.querySelector('button'); if (b && !b.disabled) { e.preventDefault(); act(b); } };
  $('formation').addEventListener('pointerdown', (e) => { if (!e.target.closest('svg')) press(e); }); $('formation').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') press(e); });
  return { draw };
})();
