// THROWAWAY client: draws what the wire sends, sends what is typed. Holds no rule.
{
const $ = (s) => document.getElementById(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
let M; let me; let hats = ['CD']; let view; let sel = null; let msg = ''; let hi = -1; let words = []; let frozen = null; let hover = false; let pop = null; const was = {}; const last = {};
const GROUND = ['PARKED', 'TAXIING', 'HOLDING_SHORT', 'LUAW', 'CLEARED_FOR_TAKEOFF', 'LANDED'];
const AIR_ONLY = /^(RC|RTERM|OTP|GA|PAT|CXL|INIT|FF|RST|ROS|CLC|CLB|ILS|PA|SA|VA|CT|TA|MA|CXA|H|CR|RON|DVIA|PD|CRZ|#|FLW|VS|PO|MARSA|S|DCT)( |\d|$)/;
const rec = (id) => view.byId[id];

function load() {
  const v = M.view(me);
  v.byId = Object.fromEntries([...v.records, ...v.places].map(r => [r.id, r]));
  view = v;
  for (const f of v.records) for (const k of ['vertical', 'speed']) {
    const t = READ[k](f); const key = `${f.id}:${k}`;
    if (last[key] !== undefined && last[key] !== t) was[key] = last[key];
    last[key] = t;
  }
}
const rows = () => {
  const out = [];
  for (const hat of hats) {
    for (const s of M.directory.sectionsOf(hat)) {
      const name = typeof s === 'string' ? s : Object.keys(s)[0];
      const list = view.records.filter(f => view.sections[f.id]?.[hat]?.section === name).map(f => ({ f, hat, s: view.sections[f.id][hat], order: view.views[M.directory.facilityOf(hat)]?.[f.id]?.order }));
      list.sort((a, b) => (a.order ?? 1e6) - (b.order ?? 1e6) || (a.s.sortKey < b.s.sortKey ? -1 : 1));
      if (hover && frozen?.[hat + name]) { const o = frozen[hat + name]; const at = (x) => { const i = o.indexOf(x.f.id); return i < 0 ? 1e6 : i; }; list.sort((a, b) => at(a) - at(b)); }
      const groups = [...new Set(list.map(x => x.s.group))];
      const g = groups.length > 1 ? groups.sort((a, b) => ((a ?? 'z') < (b ?? 'z') ? -1 : 1)) : [null];
      for (const grp of g) out.push({ hat, name, group: grp, only: groups.length <= 1, list: g.length > 1 ? list.filter(x => x.s.group === grp) : list });
    }
  }
  return out;
};
const flat = () => rows().flatMap(r => r.list.map(x => `${x.f.id}@${x.hat}`));
const at = (key) => { const [id, hat] = (key ?? '').split('@'); return rec(id) ? { id, hat, f: rec(id) } : null; };
const reqsFor = (id, hat) => view.options[id]?.[hat]?.requests ?? [];
const reqOf = (rid) => view.requests.find(r => r.id === rid);

const field = (x, fact, label, text, filed) => {
  const d = view.options[x.f.id]?.[x.hat]?.[fact]; const w = d?.writable && !x.s.dimmed;
  if (!text && !filed && !w) return '';
  const old = was[`${x.f.id}:${fact}`];
  const cls = ['f', !text && !filed ? 'unset' : '', !text && filed ? 'filed' : '', old && text ? 'was' : '', fact === 'clearance' && /HFR|VOID/.test(text) ? 'attn' : ''].join(' ');
  const body = `${old && text ? `<s>${esc(old)}</s>` : ''}${esc(text || filed || label)}`;
  const tip = esc(w ? label : d?.reason ?? label);
  return w ? `<button class="${cls}" data-edit="${fact}" title="${tip}">${body}</button>` : `<span class="${cls}" title="${tip}">${body}</span>`;
};
function stripHtml(x) {
  const { f, hat } = x; const key = `${f.id}@${hat}`; const F = f.facts;
  const mine = F.control.state !== 'NONE' && F.control.values.holder === hat;
  const ground = GROUND.includes(F.surface.state); const atc = !['OPS', 'CD'].includes(hat);
  const mark = view.views[M.directory.facilityOf(hat)]?.[f.id] ?? {};
  const rq = reqsFor(f.id, hat).map(q => ({ q, r: reqOf(q.requestId) })).filter(q => q.r);
  const ci = !rq.length && F.frequency.state === 'SENT' && F.frequency.values.position === hat;
  const vfr = F.rules.state !== 'IFR' ? ` ${F.rules.state}` : '';
  const d = READ.dest(f); const lat = view.options[f.id]?.[hat]?.lateral; const rw = (lat?.writable || view.options[f.id]?.[hat]?.clearance?.writable) && !x.s.dimmed;
  const route = [ground || d[1] !== 'LTAG' ? '' : d[0], READ.route(f), ground || d[1] !== 'LTAG' ? d[1] : ''].filter(Boolean).join(' ');
  const nowT = READ.now(f);
  const rt = route || nowT ? `${nowT ? `<b>${esc(nowT)}</b>` : ''}${esc(route)}` : rw ? '<span class="unset">ROUTE</span>' : '';
  const eobt = ground && f.filed && F.surface.state === 'PARKED' ? `<span class="m" title="proposed departure">P${hhmm(f.filed.eobtMission)}</span>` : '';
  return `<div class="strip ${sel === key ? 'sel' : ''} ${x.s.dimmed ? 'dim' : ''}" data-key="${key}" draggable="true">
<span class="own ${mine ? '' : 'other'}" ${mark.colour ? `style="background:${esc(mark.colour)}"` : ''} title="${esc(F.control.values.holder ?? 'nobody')}"></span>
<div class="tab"><b>${esc(f.callsign)}</b><span>${esc([f.aircraft.type, f.aircraft.wake].filter(Boolean).join('/'))} ${esc(f.beacon ?? '')}${vfr}</span></div>
<div class="main">${eobt}${atc ? field(x, 'surface', ground ? 'TAXI' : 'RWY', READ.surface(f)) : ''}${ground ? field(x, 'clearance', 'CLNC', READ.clearance(f)) : ''}${field(x, 'vertical', 'ALT', READ.vertical(f), ground || !atc ? (f.filed?.altitude ?? '').replace('FL', '') : '')}${ground ? '' : field(x, 'speed', 'SPD', READ.speed(f))}${mine && !x.s.dimmed && F.control.state === 'HELD' && !view.requests.some(r => r.subjectId === f.id && r.fact === 'control') ? field(x, 'frequency', 'FC', '') : ''}
${marksOf(f, hat, view).map(m => `<span class="m ${m.cls}" title="${esc(m.tip)}">${esc(m.t)}</span>`).join('')}
${rt ? (rw ? `<button class="f route" data-edit="lateral" title="ROUTE">${rt}</button>` : `<span class="f route">${rt}</span>`) : ''}${mark.remarks ? `<span class="m rem">${esc(mark.remarks)}</span>` : ''}</div>
<div class="act">${rq.map(({ r }) => `<button class="req" data-grant="${r.id}" title="${esc(REQ(r).tip)}">${esc(REQ(r).label)}</button>`).join('')}${ci ? '<button class="ci" data-ci title="on my frequency">CI</button>' : ''}</div>
<button class="more" data-more aria-label="More">⋯</button></div>`;
}
function draw() {
  const rs = rows();
  if (!hover) frozen = null; else frozen ??= Object.fromEntries(rs.map(r => [r.hat + r.name, rs.filter(q => q.hat === r.hat && q.name === r.name).flatMap(q => q.list.map(x => x.f.id))]));
  if (sel && !flat().includes(sel)) { sel = null; words = []; }
  const ends = [...new Set(hats.flatMap(h => M.directory.fieldsOf(h)))].flatMap(f => M.directory.endsOfField(f));
  $('head').innerHTML = `<span class="hat">${esc(hats.join(' '))}</span>${ends.map(e => {
    const p = rec(e); const rw = view.places.find(q => q.placeKind === 'runway' && q.values.ends.includes(e));
    const st = rw?.facts.runwayStatus?.state; const req = p?.facts.releaseSwitch?.state === 'REQUIRED';
    const t = [end(e), req ? 'REL REQD' : '', st && st !== 'OPEN' ? { CLOSED: 'CLSD', SUSPENDED_WORKS: 'WORKS', SUSPENDED_INSPECTION: 'INSP' }[st] : ''].filter(Boolean).join(' ');
    return `<button class="rwy ${req || (st && st !== 'OPEN') ? 'attn' : ''}" data-rwy="${e}" data-rw="${rw?.id ?? ''}" title="runway ${end(e)}">${t}</button>`;
  }).join('')}${hats.some(h => M.directory.mayCreate(h)) ? '<button id="add" title="New strip" aria-label="New strip">+</button>' : ''}`;
  const top = $('list').scrollTop;
  $('list').innerHTML = rs.map(r => `<div class="sec">${hats.length > 1 ? `${r.hat} ` : ''}${r.name}${r.only ? '' : ` ${r.group ? end(r.group) : ''}`}</div>${r.list.map(stripHtml).join('')}`).join('');
  $('list').scrollTop = top;
  const s = at(sel); $('tgt').textContent = s ? s.f.callsign : '';
  $('msg').textContent = msg;
  drawSim(); drawScope();
}
function drawSim() {
  const n = (h) => Object.values(M.store.world().requests).filter(r => r.to === h && r.state === 'OPEN').length;
  $('sim').innerHTML = `<div>${M.ALL.map(h => `<button data-hat="${h}" class="${hats.includes(h) ? 'on' : ''}" title="Work this position (Shift: together with the others)">${h}${n(h) ? `<b>${n(h)}</b>` : ''}</button>`).join('')}</div>
<div>${[['plan', 'new plan'], ['ga', 'pilot goes around'], ['lost', 'radar lost'], ['skip', '+5 min'], ['reset', 'reset']].map(([k, t]) => `<button class="ev" data-ev="${k}" title="simulate">${t}</button>`).join('')}</div><span class="z">${hhmm(M.clock.now())}Z</span>`;
}
function drawScope() {
  const w = $('scope').clientWidth; const h = $('scope').clientHeight; if (!w) return;
  const k = Math.min(w, h) / 70; const cx = w * 0.58; const cy = h / 2; const X = (x) => cx + x * k; const Y = (y) => cy - y * k;
  const id = at(sel)?.id;
  $('scope').innerHTML = `<svg>${[10, 20, 30, 40].map(r => `<circle cx="${cx}" cy="${cy}" r="${r * k}" fill="none" stroke="#14301f"/>`).join('')}
${Object.entries(M.FIXES).map(([n, [x, y]]) => `<path d="M${X(x)} ${Y(y) - 4}l4 7h-8z" fill="none" stroke="#2c5a3d"/><text x="${X(x) + 7}" y="${Y(y) + 4}" style="fill:#2f6344">${n}</text>`).join('')}
<line x1="${X(-0.8)}" y1="${Y(-0.6)}" x2="${X(0.8)}" y2="${Y(0.6)}" stroke="#7fae8f" stroke-width="3"/><line x1="${X(-1)}" y1="${Y(-0.76)}" x2="${X(-9.5)}" y2="${Y(-7.2)}" stroke="#1f4a30" stroke-dasharray="6 5"/>
${[...M.tracks].filter(([, t]) => t.air).map(([i, t]) => {
    const f = M.store.world().flights[i]; if (!f || f.life.state !== 'ACTIVE') return '';
    const c = f.facts.control.values.holder; const a = READ.vertical(f);
    const r = t.hdg * Math.PI / 180;
    return `<g class="t ${hats.includes(c) ? 'mine' : ''} ${i === id ? 'sel' : ''}" data-t="${i}"><line x1="${X(t.x)}" y1="${Y(t.y)}" x2="${X(t.x) + Math.sin(r) * 20}" y2="${Y(t.y) - Math.cos(r) * 20}" stroke="#3d7a55"/><rect x="${X(t.x) - 4}" y="${Y(t.y) - 4}" width="8" height="8"/><text x="${X(t.x) + 9}" y="${Y(t.y) - 9}">${esc(f.callsign)}${c ? ` ${c}` : ''}</text><text x="${X(t.x) + 9}" y="${Y(t.y) + 3}">${p3(Math.round(t.alt / 100))}${a ? ` ${esc(a)}` : ''} ${Math.round(t.kt / 10)}</text></g>`;
  }).join('')}</svg>`;
}

// ---- entries ----
function learn() {   // the words the server takes now for the selected strip
  const s = at(sel); words = s ? offers(s.id, s.hat) : [];
}
function offers(id, hat) {
  const f = M.store.world().flights[id];
  const all = M.entriesFor(me, hat, id);
  const ho = new Set(all.filter(w => w.text.startsWith('HO ')).map(w => w.text.slice(3)));
  return all.filter(w => !(f && GROUND.includes(f.facts.surface.state) && AIR_ONLY.test(w.text)) && !(f && f.facts.surface.state === 'AIRBORNE' && /^(CAF|CVIA)/.test(w.text))
    && !(/^(FC|MON) /.test(w.text) && !ho.has(w.text.split(' ')[1])) && !/^(AB|LND)$/.test(w.text));
}
const norm = (t) => t.toUpperCase().replace(/\s+/g, ' ').replace(/^ /, '');
function fold(ws) {   // a word with many endings is one chip until it is typed
  const n = {}; for (const w of ws) { const h = w.text.split(' ')[0]; if (w.text.includes(' ')) n[h] = (n[h] ?? 0) + 1; }
  const seen = new Set();
  return ws.flatMap(w => { const h = w.text.split(' ')[0]; if (!(n[h] > 2)) return [w]; if (seen.has(h)) return []; seen.add(h); return [{ text: `${h} `, open: true, fact: w.fact }]; });
}
function matches(t) { const q = norm(t); if (!q) return []; const m = words.filter(w => w.text.startsWith(q.includes(' ') ? q : q.trimEnd()) && w.text !== q); return q.includes(' ') ? m : fold(m); }
const strips = (t) => {
  const q = norm(t).trim(); if (q.length < 2 || !/[A-Z]/.test(q)) return [];
  const m = /^([A-Z]+?)(\d+)$/.exec(q);
  return flat().filter(k => { const c = at(k).f.callsign; return c.startsWith(q) || (m && c.startsWith(m[1]) && c.endsWith(m[2])); });
};
function ask(type, body) { const a = M.send(me, type, body); msg = a.ok ? '' : refusalText(a.refusal); after(); return a; }
function after() { load(); learn(); draw(); }
function enter(id, hat, text) {
  if (/^RTE /.test(text)) text = `RTE ${text.slice(4).split(' ').filter(w => w !== 'DCT' && !/^L[A-Z]{3}$/.test(w)).join(' ')}`;   // the server refuses DCT and airports in RTE
  const r = rec(id); const c = M.check(me, hat, id, text);
  const v = r.facts[c.fact]?.version;   // the version the strip showed
  const a = M.send(me, 'flight-entry', { hat, subjectId: id, text, ...(v !== undefined ? { basedOnVersion: v } : c.fact && !c.refusal ? { basedOnVersion: view.relations.find(x => x.kind === c.fact)?.version ?? 0 } : { basedOnVersion: 0 }) });
  msg = a.ok ? '' : `${r.callsign ?? end(id)} ${text}: ${refusalText(c.refusal ? c : a.refusal)}`;
  after(); return a;
}
function suggest() {
  const t = $('in').value; const m = matches(t).slice(0, 40); const st = strips(t);
  if (hi >= m.length + st.length) hi = -1;
  $('sugc').innerHTML = [...st.map(k => ({ k, t: at(k).f.callsign })), ...m.map(w => ({ w: w.text, t: w.text, open: w.open }))]
    .map((c, i) => `<button class="chip ${i === hi ? 'on' : ''}" ${c.k ? `data-pick="${c.k}"` : `data-word="${esc(c.w)}"`} title="${esc(c.k ? 'select' : tipOf(c.w))}">${esc(c.t.trim())}${c.open ? ' <i>…</i>' : ''}</button>`).join('');
}
function select(key) { if (key !== sel && msg) { $('in').value = ''; hi = -1; suggest(); } sel = key;   // a refused entry never follows to another strip
  msg = ''; learn(); draw(); }
function take(word) { const s = at(sel); if (!s) return; if (word.endsWith(' ') || words.find(w => w.text === word)?.open) { $('in').value = word; hi = -1; suggest(); $('in').focus(); return; } if (enter(s.id, s.hat, word).ok) $('in').value = ''; hi = -1; suggest(); }
function commit() {
  const t = norm($('in').value).trim(); const on = document.querySelector('#sugc .on');
  if (on) { const k = on.dataset.pick; if (k) { $('in').value = ''; hi = -1; select(k); suggest(); } else take(on.dataset.word); return; }
  if (!t) return;
  const [head, ...rest] = t.split(' ');
  const rw = [...document.querySelectorAll('[data-rwy]')].find(b => end(b.dataset.rwy) === head);
  if (rw && rest.length) { const sub = /^(AUTO|RQD)$/.test(rest[0]) ? rw.dataset.rwy : rw.dataset.rw; if (enter(sub, hats.find(h => view.options[sub]?.[h]?.[sub === rw.dataset.rwy ? 'releaseSwitch' : 'runwayStatus']?.writable) ?? hats[0], rest.join(' ')).ok) $('in').value = ''; suggest(); return; }
  const s = at(sel); const known = s && words.some(w => w.text.split(' ')[0].trim() === head || w.text === t);
  const st = known ? [] : strips(head);
  if (st.length === 1) { select(st[0]); if (rest.length) { if (run(rest.join(' '))) $('in').value = ''; else $('in').value = rest.join(' '); } else $('in').value = ''; suggest(); return; }
  if (st.length > 1 && !rest.length) { msg = 'which one?'; draw(); suggest(); return; }
  if (!s) { msg = 'no strip selected'; draw(); return; }
  if (run(t)) $('in').value = '';
  suggest();
}
function complete(id, t, ws) {   // a bare word that has one ending takes it: CTO holding short of 05 is CTO 05
  if (ws.some(w => w.text === t)) return t;
  const m = ws.filter(w => w.text.startsWith(`${t} `) && !w.open); if (m.length === 1) return m[0].text;
  const F = rec(id).facts; const v = F.surface?.values ?? {}; const own = end(v.runwayEnd ?? F.lateral?.values.approach?.runwayEnd ?? v.holdShort?.[0]);
  return !m.length && own && /^(LUAW|CTO|HS|CONT|L|TG|SG|LA|OPT)$/.test(t) ? `${t} ${own}` : t;
}
function run(t) { const s = at(sel); return enter(s.id, s.hat, complete(s.id, t, words)).ok; }
function oldest(key) { const s = at(key); const r = s && reqsFor(s.id, s.hat)[0]; return r ? { r: r.requestId, hat: s.hat } : null; }
function grant(rid, hat) { ask('flight-answer', { hat, requestId: rid, answer: 'grant' }); }
function space() {
  const s = at(sel); const r = oldest(sel);
  if (r) return grant(r.r, r.hat);
  if (s && s.f.facts.frequency.state === 'SENT' && s.f.facts.frequency.values.position === s.hat) return void enter(s.id, s.hat, 'CI');
  const k = flat().filter(oldest).sort((a, b) => Number(oldest(a).r.slice(1)) - Number(oldest(b).r.slice(1)))[0];
  if (k) select(k);
}
$('in').addEventListener('input', () => { hi = -1; msg = ''; $('msg').textContent = ''; suggest(); });
$('in').addEventListener('keydown', (e) => {
  const empty = !$('in').value.trim(); const n = document.querySelectorAll('#sugc .chip').length;
  if (e.key === 'Enter') { e.preventDefault(); commit(); }
  else if (e.key === ' ' && empty) { e.preventDefault(); $('in').value = ''; space(); }
  else if (e.key === 'Tab' && !empty) { e.preventDefault(); if (n) { hi = (hi + (e.shiftKey ? n - 1 : 1)) % n; suggest(); } }
  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault(); const d = e.key === 'ArrowDown' ? 1 : -1;
    if (!empty && n) { hi = hi < 0 ? (d > 0 ? 0 : n - 1) : (hi + d + n) % n; suggest(); } else { const l = flat(); if (l.length) select(l[(l.indexOf(sel) + d + l.length + (sel ? 0 : d > 0 ? 0 : 1)) % l.length]); }
  } else if (e.key === 'Escape') { if (!empty) { $('in').value = ''; hi = -1; msg = ''; suggest(); draw(); } else select(null); }
  else if (e.key === 'z' && e.ctrlKey && empty && at(sel)) { e.preventDefault(); const s = at(sel); ask('flight-undo', { hat: s.hat, subjectId: s.id }); }
});

// ---- popups: Esc and an outside click cancel, a commit closes ----
function open(html, el, wire) {
  const b = el.getBoundingClientRect(); const P = $('pop'); P.innerHTML = html; P.hidden = false; $('back').hidden = false;
  P.style.left = `${Math.max(4, Math.min(b.left, innerWidth - P.offsetWidth - 6))}px`;
  P.style.top = `${b.bottom + P.offsetHeight + 6 > innerHeight ? Math.max(4, b.top - P.offsetHeight - 2) : b.bottom + 2}px`;
  pop = wire; P.querySelector('input,textarea')?.focus();
}
function close() { $('pop').hidden = true; $('back').hidden = true; pop = null; $('in').focus(); }
$('back').addEventListener('mousedown', close);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('pop').hidden) { e.stopImmediatePropagation(); close(); } }, true);
$('pop').addEventListener('keydown', (e) => pop?.key?.(e));
$('pop').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) pop?.click?.(b); });
$('pop').addEventListener('input', () => pop?.input?.());
const chips = (ws) => `<div class="chips">${ws.map(w => `<button class="chip" data-w="${esc(w.text)}" title="${esc(tipOf(w.text))}">${esc(w.text.trim())}${w.open ? ' <i>…</i>' : ''}</button>`).join('')}</div>`;
function edit(id, hat, fact, el) {
  const all = offers(id, hat).filter(w => (fact === 'frequency' ? ['frequency', 'control'] : fact === 'surface' ? ['surface', 'pattern'] : [fact]).includes(w.fact) && w.text !== 'CI');
  const long = fact === 'lateral'; const f = rec(id); const route = READ.route(f);
  const go = (t) => { const a = enter(id, hat, t); if (a.ok) close(); else { $('pop').querySelector('.err').textContent = msg; msg = ''; draw(); } };
  open(`${long ? `<textarea rows="3" cols="46" aria-label="Route">${esc(route)}</textarea>` : '<input aria-label="Entry">'}<div class="err"></div>${chips(fact === 'lateral' ? fold(all) : all)}`, el, {
    click: (b) => { const w = all.find(x => x.text === b.dataset.w) ?? { text: b.dataset.w, open: true }; if (!w) return; if (w.open) { const i = $('pop').querySelector('input,textarea'); i.value = w.text; i.focus(); } else go(w.text); },
    key: (e) => {
      if (e.key !== 'Enter') return; e.preventDefault(); const t = norm(e.target.value).trim(); if (!t) return close();
      if (long && t === route) return close();
      if (long && !all.some(w => w.text.trim().split(/[ \d]/)[0] === t.split(/[ \d]/)[0] && !t.startsWith('DCT '))) return go(/^DCT \S+$/.test(t) ? t : `${f.facts.clearance.state === 'NONE' && GROUND.includes(f.facts.surface.state) ? 'CLR' : 'RTE'} ${t}`);
      go(complete(id, t, all));
    },
  });
  if (long) $('pop').querySelector('textarea').select();
}
const COL = ['#c9a227', '#3f9d6b', '#5b8def', '#b06ad9', '#d9695f'];
function more(id, hat, el) {
  const fac = M.directory.facilityOf(hat); const mk = view.views[fac]?.[id] ?? {}; const rq = reqsFor(id, hat)[0];
  open(`${rq ? '<button class="opt" data-a="UN">Unable<i>UN</i></button><button class="opt" data-a="SB">Stand by<i>SB</i></button>' : ''}<button class="opt" data-a="undo">Undo<i>Ctrl Z</i></button><button class="opt" data-a="end">Drop strip</button><div class="sw">${COL.map(c => `<button data-c="${c}" style="background:${c}" aria-label="colour"></button>`).join('')}<button data-c="" aria-label="no colour">×</button></div><input aria-label="Remarks" placeholder="REMARKS" value="${esc(mk.remarks ?? '')}"><div class="err"></div>`, el, {
    click: (b) => {
      if (b.dataset.a === 'UN' || b.dataset.a === 'SB') enter(id, hat, b.dataset.a);
      else if (b.dataset.a === 'undo') ask('flight-undo', { hat, subjectId: id });
      else if (b.dataset.a === 'end') ask('flight-end', { hat, subjectId: id });
      else ask('flight-view', { hat, subjectId: id, colour: b.dataset.c || null });
      close();
    },
    key: (e) => { if (e.key === 'Enter') { ask('flight-view', { hat, subjectId: id, remarks: e.target.value.toUpperCase() || null }); close(); } },
  });
}
function rwy(b) {
  const opts = [];
  for (const id of [b.dataset.rwy, b.dataset.rw]) for (const h of hats) { if (!rec(id)) continue; for (const w of M.entriesFor(me, h, id)) if (!opts.some(o => o.w === w.text)) opts.push({ id, h, w: w.text }); }
  if (!opts.length) return;
  open(opts.map((o, i) => `<button class="opt" data-i="${i}">${esc(tipOf(o.w))}<i>${end(b.dataset.rwy)} ${o.w}</i></button>`).join(''), b, { click: (x) => { const o = opts[x.dataset.i]; enter(o.id, o.h, o.w); close(); } });
}
function add(el) {
  const hat = hats.find(h => M.directory.mayCreate(h)); const st = { rules: 'VFR', air: !['OPS', 'CD'].includes(hat) };
  const seg = (k, opts) => `<div class="seg">${opts.map(([v, t]) => `<button data-k="${k}" data-v="${v}" class="${String(st[k]) === String(v) ? 'on' : ''}">${t}</button>`).join('')}</div>`;
  const html = () => `${seg('rules', [['VFR', 'VFR'], ['IFR', 'IFR']])}${seg('air', [['false', 'ground'], ['true', 'airborne']])}`;
  const go = () => {
    const [c, ty] = norm($('pop').querySelector('input').value).trim().split(' '); if (!c) return;
    const a = M.send(me, 'flight-create', { hat, callsign: c, rules: st.rules, airborne: st.air, ...(ty ? { aircraft: { type: ty } } : {}) });
    if (!a.ok) { $('pop').querySelector('.err').textContent = refusalText(a.refusal); return; }
    load(); const f = view.records.find(x => x.callsign === c); if (f) M.tracks.set(f.id, { x: 8, y: 14, hdg: 210, kt: st.air ? 180 : 0, alt: st.air ? 3500 : 240, air: st.air });
    msg = ''; close(); select(f ? `${f.id}@${hat}` : null);
  };
  open(`<input aria-label="Callsign and type" placeholder="CALLSIGN TYPE"><div id="segs">${html()}</div><button class="primary" data-go>Add</button><div class="err"></div>`, el, {
    click: (b) => { if ('go' in b.dataset) return go(); st[b.dataset.k] = b.dataset.k === 'air' ? b.dataset.v === 'true' : b.dataset.v; document.getElementById('segs').innerHTML = html(); $('pop').querySelector('input').focus(); },
    key: (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') go(); },
  });
}

// ---- pointer ----
$('list').addEventListener('mouseenter', () => { hover = true; frozen = null; });
$('list').addEventListener('mouseleave', () => { hover = false; draw(); });
$('list').addEventListener('click', (e) => {
  const el = e.target.closest('.strip'); if (!el) return select(null);
  const key = el.dataset.key; const [id, hat] = key.split('@'); const b = e.target.closest('button');
  if (sel !== key) select(key);
  const now = () => document.querySelector(`.strip[data-key="${key}"]`);
  if (b?.dataset.grant) grant(b.dataset.grant, hat);
  else if (b && 'ci' in b.dataset) enter(id, hat, 'CI');
  else if (b?.dataset.edit) return edit(id, hat, b.dataset.edit, now().querySelector(`[data-edit="${b.dataset.edit}"]`));
  else if (b && 'more' in b.dataset) return more(id, hat, now().querySelector('.more'));
  $('in').focus();
});
let drag = null;
$('list').addEventListener('dragstart', (e) => { drag = e.target.closest?.('.strip')?.dataset.key ?? null; });
$('list').addEventListener('dragover', (e) => { const o = e.target.closest('.strip'); if (drag && o) { e.preventDefault(); document.querySelectorAll('.over').forEach(x => x.classList.remove('over')); o.classList.add('over'); } });
$('list').addEventListener('drop', (e) => {
  const o = e.target.closest('.strip'); if (!drag || !o || o.dataset.key === drag) return; e.preventDefault();
  const r = rows().find(x => x.list.some(y => `${y.f.id}@${y.hat}` === drag)); const ks = r.list.map(y => `${y.f.id}@${y.hat}`);
  if (!ks.includes(o.dataset.key)) return;
  const to = ks.indexOf(o.dataset.key); ks.splice(ks.indexOf(drag), 1); ks.splice(to, 0, drag);
  ks.forEach((k, i) => { const [id, hat] = k.split('@'); M.send(me, 'flight-view', { hat, subjectId: id, order: i }); }); frozen = null; after();
});
$('head').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b?.id === 'add') add(b); else if (b) rwy(b); });
$('sugc').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b?.dataset.pick) { $('in').value = ''; select(b.dataset.pick); suggest(); } else if (b) take(b.dataset.word); $('in').focus(); });
$('scope').addEventListener('click', (e) => { const g = e.target.closest('.t'); const k = g && flat().find(x => x.startsWith(`${g.dataset.t}@`)); select(k ?? null); $('in').focus(); });
$('sim').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.hat) { const h = b.dataset.hat; hats = e.shiftKey ? (hats.includes(h) && hats.length > 1 ? hats.filter(x => x !== h) : M.ALL.filter(x => x === h || hats.includes(x))) : [h]; M.setHats('me', hats); $('in').value = ''; hi = -1; suggest(); sel = null; msg = ''; frozen = null; after(); }
  else {
    const s = at(sel); const W = (fact, kind, args = {}) => M.store.apply({ source: 'world', subjectId: s.id, fact, kind, args });
    if (b.dataset.ev === 'reset') return start();
    if (b.dataset.ev === 'plan') M.post(`GHOST${20 + Math.floor(Math.random() * 70)}`, ['P1', 'P2', 'P3'][Math.floor(Math.random() * 3)], 'F16');
    if (b.dataset.ev === 'skip') M.skip(300000);
    if (s && b.dataset.ev === 'ga') W('pattern', 'goAround');
    if (s && b.dataset.ev === 'lost') W('radarId', 'lost');
    after();
  }
  $('in').focus();
});
$('split').addEventListener('mousedown', (e) => {
  e.preventDefault(); const mv = (m) => { $('panel').style.width = `${Math.max(300, Math.min(innerWidth - 60, m.clientX))}px`; drawScope(); };
  addEventListener('mousemove', mv); addEventListener('mouseup', () => removeEventListener('mousemove', mv), { once: true });
});
addEventListener('resize', drawScope);
function start() { M = MOCK.createMock(); for (const k of [was, last]) for (const i of Object.keys(k)) delete k[i]; me = M.session('me', hats); sel = null; msg = ''; frozen = null; after(); $('in').value = ''; suggest(); $('in').focus(); window.M = M; }
start();
let busy = false;
setInterval(() => { if (busy || drag && document.querySelector('.over')) return; busy = true; M.tick(); const before = M.store.seq; if (before !== start.seq) { start.seq = before; after(); } else { drawSim(); drawScope(); } busy = false; }, 1000);
addEventListener('dragend', () => { drag = null; document.querySelectorAll('.over').forEach(x => x.classList.remove('over')); });
}
