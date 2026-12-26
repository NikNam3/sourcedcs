'use strict';
// The FORMATION panel, for the screen commander: every ship's station on the carrier. Ships are moved one by one or by choosing a formation; all changes are a plan until ACCEPT, then the ships steer for them by themselves. A layout can be kept under a name.
const Formation = (() => {
  const $ = (id) => document.getElementById(id), s = Sim.s, html = {}, put = (id, h) => { if (html[id] !== h) $(id).innerHTML = html[id] = h; }, { DASH, open, clock } = DeckWind, IN = 0.4, CLOSE = 14, APART = 1; let pick = null, plan = null, held = false;
  const list = () => ESCORTS.list(), order = () => plan ?? ESCORTS.state(), copy = (o) => ({ name: o.name, st: o.st.map(q => [...q]), guard: o.guard }), xy = ([b, r]) => [r * Math.sin(PL.rad(b)), r * Math.cos(PL.rad(b))], far = (a, b) => { const [x, y] = xy(a), [u, v] = xy(b); return Math.hypot(x - u, y - v); };
  const edit = (f) => { plan = plan ?? copy(ESCORTS.state()); f(plan); }, same = (a, b) => far(a, b) < 0.01;
  /** Every ship with the station shown, where she is, and what is wrong with it. */
  function rows(cv) {
    const o = order(), now = ESCORTS.state(), up = open(Sim.current().phase), st = list().map((_, i) => ESCORTS.placed(o, i));
    return list().map((e, i) => {
      const dx = e.x - cv.x, dy = e.y - cv.y, pos = [PL.n360(Math.atan2(dx, dy) * 180 / Math.PI - s.ref), Math.hypot(dx, dy)], old = ESCORTS.placed(now, i), moved = !same(old, st[i]), off = moved ? far(pos, st[i]) : e.off, guard = o.guard === i;
      const near = guard ? '' : st[i][1] < APART ? 'CVN' : list().find((_, k) => k !== i && o.guard !== k && far(st[i], st[k]) < APART)?.name ?? '';
      return { type: e.type, name: e.name, pos, old, st: st[i], moved, off, away: off >= IN, mins: off < IN ? '' : clock(off / CLOSE * 60), bad: near, lane: !guard && DeckLanes.inWay(...st[i]), inNow: up && !guard && DeckLanes.inWay(...pos), guard };
    });
  }
  function draw(c) {
    const o = order(), q = rows(c.ship), g = q[pick], bad = q.filter(x => x.bad), names = Object.keys(ESCORTS.FORMS), own = names.includes(o.name) && !ESCORTS.FIXED.includes(o.name), go = plan && !bad.length; StationPlan.draw(q, pick, held, n3(s.ref));
    put('fform', `<h3>FORMATION</h3><div class="fpick"><button data-a="form">${o.name || 'OWN'} \u25be</button><button data-a="save" ${o.name ? 'disabled' : ''}>SAVE</button><button data-a="drop" ${own ? '' : 'disabled'}>DELETE</button></div>`);
    put('flist', `<table><thead><tr><th>SHIP</th><th title="On the course for flying">REL</th><th title="NM">RNG</th><th title="Until she is on her station">TIME</th></tr></thead><tbody>${q.map((x, i) => `<tr data-i="${i}" class="${pick === i ? 'pk' : ''} ${x.moved ? 'mv' : ''}"><th scope="row"><button data-a="pick" data-v="${i}">${x.name}</button></th><td>${n3(x.st[0])}</td><td>${x.st[1].toFixed(1)}</td><td><u class="${x.inNow || x.bad ? 'red' : x.lane || x.away ? 'yel' : ''}">${x.mins || 'IN'}</u>${x.guard ? '<em title="Plane guard">PG</em>' : ''}</td></tr>`).join('')}</tbody></table>`);
    put('fone', g ? `<h3>${g.name}</h3><div class="rds"><div class="rd"><i>REL</i><button data-a="b?" ${g.guard ? 'disabled' : ''}>${n3(g.st[0])}</button></div><div class="rd"><i>RNG</i><button data-a="r?" ${g.guard ? 'disabled' : ''}>${g.st[1].toFixed(1)}</button></div><div class="rd"><i>PLANE GUARD</i><div class="keys">${[['OFF', 'off'], ['ON', 'on']].map(([t, v]) => `<button data-a="guard" data-v="${v}" class="${(v === 'on') === g.guard ? 'on' : ''}">${t}</button>`).join('')}</div></div></div>` : '');
    const most = Math.max(0, ...q.map(x => (x.away ? x.off : 0))) / CLOSE * 60, n = q.filter(x => x.moved).length;
    put('fgo', `<div class="sum"><i>MOVED</i><b>${plan ? n : DASH}</b><i title="Until the last ship is on her station">FORMED IN</i><b>${most ? clock(most) : DASH}</b></div><div class="keys two"><button data-a="cancel" ${plan ? '' : 'disabled'}>CANCEL</button><button data-a="accept" class="${go ? 'go' : ''}" ${go ? '' : 'disabled'}>ACCEPT</button></div>`);
    const w = Sim.list().find(x => !x.done), t = w && (w.s ?? s.info[w.key]?.s), names2 = (l) => (l.length > 2 ? `${l.length} SHIPS` : l.map(x => x.name).join(', ')), ahead = (x) => Math.cos(PL.rad(x)) > 0, out = [];
    for (const [k, front] of [['LAUNCH', true], ['LANDING', false]]) { const a = q.filter(x => x.inNow && ahead(x.pos[0]) === front), b = q.filter(x => !x.inNow && x.lane && ahead(x.st[0]) === front); if (a.length) out.push([`${names2(a)} IN ${k} LANE`, 1]); if (b.length) out.push([`${names2(b)} STATION IN ${k} LANE`, 0]); }
    for (const x of bad.slice(0, 1)) out.push([`${x.name} UNDER ${APART} NM FROM ${x.bad}`, 1]); if (t && t > s.now && most > t - s.now) out.push([`NOT FORMED BY ${hhmm(t)}`, 0]);
    put('falarm', `<h3>ALARM SUMMARY</h3><div>${out.slice(0, 4).map(([x, red]) => `<span class="${red ? 'red' : 'yel'}">${x}</span>`).join('')}</div>`);
  }
  const move = (i, st) => edit(p => { if (p.guard === i) p.guard = -1; p.st[i] = st; p.name = ''; });
  StationPlan.listen((i) => { pick = i; Sim.paint(); }, (i, b, r) => { held = true; move(i, [b, r]); Sim.paint(); }, () => { held = false; Sim.paint(); });
  function act(b) {
    const { a, v } = b.dataset, st = pick === null ? null : ESCORTS.placed(order(), pick), num = (label, ok, f) => Popup.show(b, { label, input: true, choices: [], ok, pick: (x) => { move(pick, f(+x)); Sim.paint(); } });
    if (a === 'pick') pick = +v === pick ? null : +v; if (a === 'form') return Popup.show(b, { choices: Object.keys(ESCORTS.FORMS).map(n => [n, n]), on: order().name, pick: (n) => { edit(p => { p.name = n; p.st = ESCORTS.FORMS[n].map(q => [...q]); }); Sim.paint(); } });
    if (a === 'save') return Popup.show(b, { label: 'Name', input: true, choices: [], read: (t) => t.trim().toUpperCase(), ok: (t) => /^[\w -]{1,12}$/.test(t.trim()) && !ESCORTS.FIXED.includes(t.trim().toUpperCase()), pick: (n) => { ESCORTS.save(n, order().st); if (plan) plan.name = n; else ESCORTS.set({ ...copy(ESCORTS.state()), name: n }); Sim.paint(); } });
    if (a === 'drop') { ESCORTS.drop(order().name); if (plan) plan.name = ''; else ESCORTS.set({ ...copy(ESCORTS.state()), name: '' }); }
    if (a === 'guard') edit(p => { p.guard = v === 'on' ? pick : p.guard === pick ? -1 : p.guard; }); if (a === 'b?') return num('Relative bearing', (t) => /^\d{1,3}$/.test(t) && +t >= 1 && +t <= 360, (x) => [x % 360, st[1]]); if (a === 'r?') return num('Range, NM', (t) => /^\d{1,2}(\.\d)?$/.test(t) && +t >= APART && +t <= 10, (x) => [st[0], x]);
    if (a === 'cancel') plan = null; if (a === 'accept' && plan) { ESCORTS.set(plan); plan = null; } Sim.paint();
  }
  const press = (e) => { const b = e.target.closest('button') ?? e.target.closest('tr[data-i]')?.querySelector('button'); if (b && !b.disabled) { e.preventDefault(); act(b); } };
  $('formation').addEventListener('pointerdown', (e) => { if (!e.target.closest('svg')) press(e); }); $('formation').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') press(e); });
  return { draw };
})();
