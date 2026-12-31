const O = require('CRC/src/flight/ship/deck/outline.js'), { NIMITZ: plan } = require('CRC/src/flight/ship/deck/plans/index.js'), { TYPES } = require('CRC/src/flight/ship/deck/types.js');
const half = require('virtual:half'), ours = require('virtual:ours'), photos = require('virtual:photos');
const $ = (id) => document.getElementById(id), cv = $('deck'), g = cv.getContext('2d'), SETS = ['LAUNCH', 'RECOVERY', 'BOTH'], KEY = 'deck-layouts-1';
const COL = { FA18: '#7fb3dc', F14: '#d58a66', E2: '#b9c4cf', S3: '#cbbd8a' }, NAME = { FA18: 'Hornet', F14: 'Tomcat', E2: 'E-2', S3: 'S-3' };
const LANE = { PEOPLE: ['People', 'rgba(110,220,140,.28)', '#6edc8c'], JETS: ['Jets and tugs', 'rgba(255,190,70,.25)', '#ffbe46'] }, SPOT = { IDLE: ['Idle people', '#6edc8c'], TUGS: ['Tugs', '#ff9f3c'], CARTS: ['Weapons carts', '#e0483e'] };
const fresh = (set) => ({ jets: structuredClone(ours.layouts[set]), lanes: [], marks: [], keep: [...plan.keep[set]], note: '' });
let doc = null; try { doc = JSON.parse(localStorage.getItem(KEY)); } catch { /* none */ }
if (!doc?.LAUNCH || !doc?.RECOVERY || !doc?.BOTH) doc = Object.fromEntries(SETS.map(s => [s, fresh(s)]));
let set = 'LAUNCH', tool = 'MOVE', sel = new Set(), past = [], drag = null, at = null, lane = null, view = { x: 0, y: 0, k: 4 }, photo = '';
const L = () => doc[set], jet = (side) => L().jets.find(j => j.side === side), free = (type) => ours.wing.filter(w => (!type || w.type === type) && !jet(w.side));
const remember = () => { past.push(JSON.stringify(doc)); if (past.length > 80) past.shift(); };
const X = f => view.x + f * view.k, Y = r => view.y + r * view.k, un = (e) => { const b = cv.getBoundingClientRect(); return { f: (e.clientX - b.left - view.x) / view.k, r: (e.clientY - b.top - view.y) / view.k }; };
const turn = (h) => ((h % 360) + 360) % 360, num = (id) => Number($(id).value);
const shape = ({ f, r, h, type }) => { const a = h * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), p = half[type]; return [...p, ...[...p].reverse().map(([x, y]) => [x, -y])].map(([x, y]) => [f + x * c - y * s, r + x * s + y * c]); };
const inside = (P, { f, r }) => { let is = false; for (let i = 0, j = P.length - 1; i < P.length; j = i, i += 1) if ((P[i][1] > r) !== (P[j][1] > r) && f < (P[j][0] - P[i][0]) * (r - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) is = !is; return is; };
const hit = (p) => [...L().jets].reverse().find(j => inside(shape(j), p));
const nearest = (j) => L().jets.reduce((b, o) => { if (o === j || Math.hypot(o.f - j.f, o.r - j.r) > 40) return b; const m = O.gapOf(j, o); return m < b.m ? { m, side: o.side } : b; }, { m: Infinity, side: null });
const { isInCatapultArea } = require('CRC/src/flight/ship/deck/catapult-area.js'), G = require('CRC/src/flight/ship/deck/geometry.js');
// Wheels from the middle: main wheels, then the nose wheel. Wheelbase and track as published; how far the main wheels are behind the middle is by eye.
const WHEELS = Object.fromEntries(Object.entries({ FA18: [5.42, 3.11], F14: [7.02, 5], E2: [7.06, 5.93], S3: [5.7, 4.2] }).map(([t, [base, track]]) => [t, [[-1.5, track / 2], [-1.5, -track / 2], [base - 1.5, 0]]])), RIM_M = 0.4;
const wheelsOf = (j) => { const a = j.h * Math.PI / 180; return WHEELS[j.type].map(([x, y]) => ({ f: j.f + x * Math.cos(a) - y * Math.sin(a), r: j.r + x * Math.sin(a) + y * Math.cos(a) })); };
const isWheelOn = (p) => inside(plan.hull, p) && G.toEdge(plan.hull, p) >= RIM_M;
const hitsIsland = (j) => { const P = shape(j); return P.some(([f, r]) => inside(plan.island, { f, r })) || plan.island.some(([f, r]) => inside(P, { f, r })); };
/** What is wrong with where it stands, or null; and what it stands on. */
function standing(j) {
  const off = wheelsOf(j).filter(p => !isWheelOn(p)).length, over = shape(j).filter(([f, r]) => !inside(plan.hull, { f, r })).map(([f, r]) => G.toEdge(plan.hull, { f, r }));
  return { bad: off === 3 ? 'OFF DECK' : off ? `${off} WHEEL${off > 1 ? 'S' : ''} OFF DECK` : hitsIsland(j) ? 'IN THE ISLAND' : null, overM: over.length ? Math.max(...over) : 0,
    on: [...Object.keys(plan.elevators).filter(no => O.isOver(j, plan.elevators[no].opening, 0)).map(no => `elevator ${no}`), ...Object.keys(plan.catapults).filter(no => isInCatapultArea(plan, j, no, j.type)).map(no => `catapult ${no}`), ...(G.isInLandingArea(plan, j) ? ['the landing area'] : [])] };
}
const toLine = (p, [a, b], [c, d]) => { const u = c - a, v = d - b, t = Math.min(1, Math.max(0, ((p.f - a) * u + (p.r - b) * v) / (u * u + v * v || 1))); return Math.hypot(p.f - a - t * u, p.r - b - t * v); };

function row(a, b) { // jets side by side along that line, each as far from the last as asked
  const type = $('rowType').value, list = free(type === 'MIX' ? null : type).filter(w => type !== 'MIX' || ['FA18', 'F14'].includes(w.type)), gap = num('gap'), long = Math.hypot(b.f - a.f, b.r - a.r), u = long ? [(b.f - a.f) / long, (b.r - a.r) / long] : [1, 0], h = turn(Math.atan2(u[1], u[0]) * 180 / Math.PI + num('angle')), out = [];
  let m = 0;
  for (const w of list) {
    const put = (x) => ({ side: w.side, type: w.type, f: a.f + u[0] * x, r: a.r + u[1] * x, h });
    if (out.length) { m += 4; while (O.gapOf(out.at(-1), put(m)) < gap && m < 400) m += 0.2; }
    if (m > long && out.length) break;
    out.push(put(m));
  }
  return out;
}

function poly(P, fill, line, w = 1, dash = [], isOpen = false) { g.beginPath(); P.forEach(([f, r], i) => (i ? g.lineTo(X(f), Y(r)) : g.moveTo(X(f), Y(r)))); if (!isOpen) g.closePath(); if (fill) { g.fillStyle = fill; g.fill(); } if (line) { g.strokeStyle = line; g.lineWidth = w; g.setLineDash(dash); g.stroke(); g.setLineDash([]); } }
function text(f, r, t, col, px = 11) { g.fillStyle = col; g.font = `600 ${px}px system-ui,sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, X(f), Y(r)); }
const drawLane = (l, on) => { g.lineJoin = 'round'; g.lineCap = 'round'; poly(l.points, null, LANE[l.kind][1], l.wide * view.k, [], true); poly(l.points, null, on ? '#fff' : LANE[l.kind][2], 1.5, [6, 5], true); };
function draw() {
  const b = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1; cv.width = b.width * dpr; cv.height = b.height * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, b.width, b.height);
  poly(plan.hull, '#3a424a', '#a4adb5', 1.5);
  if (photo && pics[photo]?.complete) { g.globalAlpha = 0.75; g.drawImage(pics[photo], X(-165), Y(-46), 345 * view.k, 92 * view.k); g.globalAlpha = 1; poly(plan.hull, null, '#a4adb5', 1.5); }
  const a = plan.landingArea, m = (f) => a.r - (f - a.f) * Math.tan(a.deg * Math.PI / 180), w = a.halfWidth;
  for (const s of [-w, w]) poly([[-160, m(-160) + s], [a.untilF, m(a.untilF) + s]], null, '#9aa4ad', 1, [8, 5], true);
  for (const [no, [f, r, h]] of Object.entries(plan.catapults)) { const t = Math.tan(h * Math.PI / 180); poly([[f, r], [f + 95, r + 95 * t]], null, '#c3ccd4', 1.5, [], true); text(f + 98, r + 98 * t, no, '#c3ccd4', 12); }
  for (const [no, e] of Object.entries(plan.elevators)) { poly(e.opening, null, '#e8c65a', 1); const c = e.opening.reduce((q, p) => [q[0] + p[0] / e.opening.length, q[1] + p[1] / e.opening.length], [0, 0]); text(c[0], Math.sign(c[1]) * 43, `Elevator ${no}`, '#cdb765', 11); }
  poly(plan.island, '#1c2126', '#9aa4ad');
  for (const l of L().lanes) drawLane(l, sel.has(l));
  if (lane) drawLane({ ...lane, points: [...lane.points, ...(at ? [[at.f, at.r]] : [])] }, true);
  for (const [n, [f, r, h]] of Object.entries(plan.spots)) { const on = L().keep.includes(Number(n)); if (Number(n) > 4) { poly(shape({ f, r, h, type: 'FA18' }), null, on ? '#ffffff' : '#6b757e', on ? 1.6 : 0.7, [4, 3]); text(f, r, n, on ? '#fff' : '#7b858e'); } }
  const where = new Map(L().jets.map(j => [j, standing(j)])), over = new Map(L().jets.map(j => [j, nearest(j)]));
  for (const j of L().jets) { const n = over.get(j), st = where.get(j), bad = st.bad || n.m < 0 ? '#ff4d42' : n.m < 1 ? '#ffa23c' : '#10151a'; poly(shape(j), COL[j.type], sel.has(j.side) ? '#fff' : bad, sel.has(j.side) ? 2.5 : st.bad ? 3 : n.m < 1 ? 2 : 1); for (const p of wheelsOf(j)) { g.beginPath(); g.arc(X(p.f), Y(p.r), Math.max(1.6, 0.35 * view.k), 0, 7); g.fillStyle = isWheelOn(p) ? '#10151a' : '#ff4d42'; g.fill(); } if (st.bad) text(j.f, j.r + (j.r > 0 ? 12 : -12), st.bad, '#ff6b5e', 12); text(j.f - 2 * Math.cos(j.h * Math.PI / 180), j.r - 2 * Math.sin(j.h * Math.PI / 180), j.side, '#0d1216', Math.max(9, 2.6 * view.k)); }
  for (const x of L().marks) { g.beginPath(); g.arc(X(x.f), Y(x.r), 3.2 * view.k, 0, 7); g.fillStyle = `${SPOT[x.kind][1]}55`; g.fill(); g.strokeStyle = sel.has(x) ? '#fff' : SPOT[x.kind][1]; g.lineWidth = 1.5; g.stroke(); text(x.f, x.r, SPOT[x.kind][0], '#fff', 10); }
  if (drag?.kind === 'ROW') for (const j of row(drag.from, at)) { const no = standing(j).bad; poly(shape(j), no ? 'rgba(255,77,66,.45)' : 'rgba(255,255,255,.35)', no ? '#ff4d42' : '#fff', 1.2); }
  if (drag?.kind === 'BOX') poly([[drag.from.f, drag.from.r], [at.f, drag.from.r], [at.f, at.r], [drag.from.f, at.r]], 'rgba(255,255,255,.08)', '#fff', 1, [4, 3]);
  side(over, where);
}
function side(over, where) {
  const all = [...over.values()].map(n => n.m).filter(Number.isFinite), least = Math.min(...all);
  $('count').textContent = `${L().jets.length} on deck, ${ours.wing.length - L().jets.length} below`;
  $('least').textContent = all.length ? `${least < 0 ? 'touching' : `${least.toFixed(1)} m`}` : '';
  const off = L().jets.filter(j => where.get(j).bad); $('off').textContent = off.length ? off.map(j => j.side).join(', ') : 'none'; $('off').className = off.length ? 'bad' : '';
  $('least').className = least < 0 ? 'bad' : least < 1 ? 'warn' : '';
  const one = sel.size === 1 && jet([...sel][0]), n = one && over.get(one); const w1 = one ? where.get(one) : null; $('where').textContent = one ? w1.bad ?? `On deck${w1.overM > 0.3 ? `, ${w1.overM.toFixed(1)} m over the edge` : ''}` : ''; $('where').className = w1?.bad ? 'bad' : 'ok'; $('on').textContent = w1?.on.length && w1.bad !== 'OFF DECK' ? `On ${w1.on.join(', ')}` : '';
  $('picked').textContent = one ? `${one.side} ${NAME[one.type]}, turned ${Math.round(one.h)}°, ${Number.isFinite(n.m) ? `${n.m < 0 ? 'touches' : `${n.m.toFixed(1)} m from`} ${n.side}` : 'alone'}` : sel.size ? `${sel.size} picked` : 'nothing picked';
  $('below').innerHTML = Object.keys(NAME).map(t => { const l = free(t); return l.length ? `<div class="ty"><i style="background:${COL[t]}"></i>${NAME[t]}</div>${l.map(w => `<button data-put="${w.side}">${w.side}</button>`).join('')}` : ''; }).join('') || 'all on deck';
  for (const b of document.querySelectorAll('[data-set]')) b.classList.toggle('on', b.dataset.set === set); for (const b of document.querySelectorAll('[data-tool]')) b.classList.toggle('on', b.dataset.tool === tool);
  $('rowBox').hidden = tool !== 'ROW'; $('laneBox').hidden = !tool.startsWith('LANE'); if (document.activeElement !== $('note')) $('note').value = L().note;
  try { localStorage.setItem(KEY, JSON.stringify(doc)); } catch { /* kept in the file only */ }
}
const pics = Object.fromEntries(Object.entries(photos).map(([k, src]) => { const i = new Image(); i.onload = draw; i.src = src; return [k, i]; }));
function fit() { const b = cv.getBoundingClientRect(); view.k = Math.min(b.width / 356, b.height / 104); view.x = b.width / 2 - 5 * view.k; view.y = b.height / 2; draw(); }
const endLane = () => { if (lane?.points.length > 1) { remember(); L().lanes.push(lane); } lane = null; draw(); };
function use(t) { endLane(); tool = t; draw(); }
const rotate = (by, isWhole) => { const js = L().jets.filter(j => sel.has(j.side)); if (!js.length) return; remember(); const c = js.reduce((q, j) => ({ f: q.f + j.f / js.length, r: q.r + j.r / js.length }), { f: 0, r: 0 }), a = by * Math.PI / 180; for (const j of js) { if (isWhole) { const f = j.f - c.f, r = j.r - c.r; j.f = c.f + f * Math.cos(a) - r * Math.sin(a); j.r = c.r + f * Math.sin(a) + r * Math.cos(a); } j.h = turn(j.h + by); } draw(); };
const away = () => { if (!sel.size) return; remember(); const l = L(); l.jets = l.jets.filter(j => !sel.has(j.side)); l.lanes = l.lanes.filter(x => !sel.has(x)); l.marks = l.marks.filter(x => !sel.has(x)); sel.clear(); draw(); };
/** The same again beside it, as far away as the gap for rows says; of a group each keeps its place in it. Jets come from those below. */
function duplicate() {
  const js = L().jets.filter(j => sel.has(j.side)), things = [...L().lanes, ...L().marks].filter(x => sel.has(x)); if (!js.length && !things.length) return;
  const left = Object.fromEntries(Object.keys(NAME).map(t => [t, free(t)])), copies = js.map(j => [j, left[j.type].shift()]).filter(([, w]) => w).map(([j, w]) => ({ ...j, side: w.side })), short = js.length - copies.length;
  $('saved').textContent = short ? `${short} not duplicated: none of that kind left below` : ''; if (!copies.length && !things.length) return;
  remember(); const a = (js[0]?.h ?? 0) * Math.PI / 180, u = js.length ? [-Math.sin(a), Math.cos(a)] : [0, 1], gap = num('gap'), at2 = (j, m) => ({ ...j, f: j.f + u[0] * m, r: j.r + u[1] * m });
  const spots = [1, -1].map((s) => { let m = js.length ? 0 : 8; while (copies.length && m < 200 && copies.some(c => L().jets.some(o => Math.hypot(o.f - c.f - u[0] * m * s, o.r - c.r - u[1] * m * s) < 40 && O.gapOf(at2(c, m * s), o) < gap - 0.05))) m += 0.2; return m * s; }).map(m => ({ m, isOn: copies.every(c => !standing(at2(c, m)).bad) })), { m } = [...spots].sort((x, y) => y.isOn - x.isOn || Math.abs(x.m) - Math.abs(y.m))[0];
  const newJets = copies.map(c => at2(c, m)), lanes = things.filter(x => x.points).map(x => ({ ...x, points: x.points.map(([f, r]) => [f + u[0] * m, r + u[1] * m]) })), marks = things.filter(x => !x.points).map(x => at2(x, m));
  L().jets.push(...newJets); L().lanes.push(...lanes); L().marks.push(...marks); sel = new Set([...newJets.map(j => j.side), ...lanes, ...marks]); tool = 'MOVE'; draw();
}
const undo = () => { if (!past.length) return; doc = JSON.parse(past.pop()); sel.clear(); draw(); };

cv.addEventListener('pointerdown', (e) => {
  at = un(e); cv.setPointerCapture(e.pointerId);
  if (e.button === 1 || e.button === 2) { drag = { kind: 'PAN', x: e.clientX - view.x, y: e.clientY - view.y }; return; }
  if (tool === 'ROW') { drag = { kind: 'ROW', from: at }; draw(); return; }
  if (tool.startsWith('LANE')) { lane ??= { kind: tool.slice(5), wide: num('wide'), points: [] }; lane.points.push([at.f, at.r]); draw(); return; }
  if (tool.startsWith('MARK')) { remember(); L().marks.push({ kind: tool.slice(5), f: at.f, r: at.r }); draw(); return; }
  const j = hit(at), mark = j ? null : L().marks.find(x => Math.hypot(x.f - at.f, x.r - at.r) < 3.2), l = j || mark ? null : L().lanes.find(x => x.points.some((p, i) => i && toLine(at, x.points[i - 1], p) < x.wide / 2)), key = j?.side ?? mark ?? l;
  if (!key) { if (!e.shiftKey) sel.clear(); drag = { kind: 'BOX', from: at }; draw(); return; }
  if (e.shiftKey && sel.has(key)) sel.delete(key); else if (!sel.has(key)) { if (!e.shiftKey) sel.clear(); sel.add(key); }
  drag = { kind: 'MOVE', last: at, before: JSON.stringify(doc), isMoved: false }; draw();
});
cv.addEventListener('pointermove', (e) => {
  at = un(e);
  if (drag?.kind === 'PAN') { view.x = e.clientX - drag.x; view.y = e.clientY - drag.y; }
  if (drag?.kind === 'MOVE') { const f = at.f - drag.last.f, r = at.r - drag.last.r; drag.isMoved = true; for (const s of sel) { if (typeof s === 'string') { const j = jet(s); if (j) { j.f += f; j.r += r; } } else if (s.points) s.points = s.points.map(([a, b]) => [a + f, b + r]); else { s.f += f; s.r += r; } } drag.last = at; }
  if (drag || lane) draw();
});
cv.addEventListener('pointerup', () => {
  if (drag?.kind === 'ROW') { const js = row(drag.from, at); if (js.length && Math.hypot(at.f - drag.from.f, at.r - drag.from.r) > 3) { remember(); L().jets.push(...js); sel = new Set(js.map(j => j.side)); tool = 'MOVE'; } }
  if (drag?.kind === 'BOX') { const [a, b] = [drag.from, at]; for (const j of L().jets) if (j.f > Math.min(a.f, b.f) && j.f < Math.max(a.f, b.f) && j.r > Math.min(a.r, b.r) && j.r < Math.max(a.r, b.r)) sel.add(j.side); }
  if (drag?.kind === 'MOVE' && drag.isMoved) past.push(drag.before);
  drag = null; draw();
});
cv.addEventListener('dblclick', (e) => { if (lane) { lane.points.pop(); endLane(); return; } if (tool !== 'MOVE') return; const p = un(e), n = Object.entries(plan.spots).find(([no, [f, r, h]]) => Number(no) > 4 && inside(shape({ f, r, h, type: 'FA18' }), p)); if (!n || hit(p)) return; remember(); const no = Number(n[0]), k = L().keep; L().keep = k.includes(no) ? k.filter(x => x !== no) : [...k, no].sort((a, b) => a - b); draw(); });
cv.addEventListener('contextmenu', e => e.preventDefault());
cv.addEventListener('wheel', (e) => { e.preventDefault(); const d = Math.sign(e.deltaY || e.deltaX); if (sel.size && !e.ctrlKey && [...sel].some(s => typeof s === 'string')) { rotate(d * (e.altKey ? 1 : 5), e.shiftKey); return; } const p = un(e), k = view.k * (d < 0 ? 1.15 : 1 / 1.15); view.x += p.f * (view.k - k); view.y += p.r * (view.k - k); view.k = k; draw(); }, { passive: false });
addEventListener('keydown', (e) => {
  if (['TEXTAREA', 'INPUT', 'SELECT'].includes(e.target.tagName)) return;
  const k = e.key.toLowerCase(), step = { arrowleft: [-0.5, 0], arrowright: [0.5, 0], arrowup: [0, -0.5], arrowdown: [0, 0.5] }[k];
  if (k === 'z' && (e.ctrlKey || e.metaKey)) undo(); else if (k === 'd') duplicate(); else if (k === 'delete' || k === 'backspace') away(); else if (k === 'escape') { lane = null; sel.clear(); tool = 'MOVE'; draw(); } else if (k === 'enter') endLane(); else if (k === 'q') rotate(-5, e.shiftKey); else if (k === 'e') rotate(5, e.shiftKey);
  else if (k === 'a' && (e.ctrlKey || e.metaKey)) { sel = new Set(L().jets.map(j => j.side)); draw(); } else if (step && sel.size) { remember(); for (const j of L().jets) if (sel.has(j.side)) { j.f += step[0]; j.r += step[1]; } draw(); } else return;
  e.preventDefault();
});
document.addEventListener('click', (e) => {
  const d = e.target.dataset ?? {};
  if (d.set) { endLane(); set = d.set; sel.clear(); draw(); } if (d.tool) use(d.tool);
  if (d.put) { remember(); const w = ours.wing.find(x => x.side === d.put); L().jets.push({ ...w, f: 20, r: 0, h: 0 }); sel = new Set([w.side]); tool = 'MOVE'; draw(); }
  if (d.do === 'empty') { remember(); L().jets = []; sel.clear(); draw(); } if (d.do === 'ours') { remember(); L().jets = structuredClone(ours.layouts[set]); sel.clear(); draw(); }
  if (d.do === 'undo') undo(); if (d.do === 'fit') fit(); if (d.do === 'away') away();
  if (d.do === 'copy') duplicate(); if (d.do === 'flip') rotate(180, false);
  if (d.do === 'save') { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify({ ship: 'NIMITZ', layouts: doc }, null, 1)], { type: 'application/json' })); a.download = 'deck-layouts.json'; a.click(); $('saved').textContent = 'Saved as deck-layouts.json in your downloads'; }
});
$('open').addEventListener('change', async (e) => { try { const v = JSON.parse(await e.target.files[0].text()).layouts; if (!SETS.every(s => Array.isArray(v[s]?.jets))) throw new Error('no layouts in it'); remember(); doc = v; sel.clear(); draw(); $('saved').textContent = 'Opened'; } catch (x) { $('saved').textContent = `Not opened: ${x.message}`; } e.target.value = ''; });
$('copy').addEventListener('change', (e) => { if (e.target.value) { remember(); doc[set] = structuredClone(doc[e.target.value]); sel.clear(); draw(); } e.target.value = ''; });
$('photo').addEventListener('change', (e) => { photo = e.target.value; draw(); });
$('note').addEventListener('input', (e) => { L().note = e.target.value; localStorage.setItem(KEY, JSON.stringify(doc)); });
addEventListener('resize', fit); fit();
window.editor = { doc: () => doc, X, Y };
