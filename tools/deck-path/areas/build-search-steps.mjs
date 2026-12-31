// node build-search-steps.mjs <repo directory> <output of search-steps.cjs over all plans>   writes deck-search.html: the searches that find nothing, by cause
import fs from 'node:fs'; import path from 'node:path';
const repo = path.resolve(process.argv[2]), here = import.meta.dirname, { paint } = await import(`${repo}/crc-desktop/app/public/js/panels/ship/deck/deck-paint-nimitz.js`), K = 10, cm = (v) => +(v * K).toFixed(1), o = fs.readFileSync(`${repo}/crc-sync/src/flight/ship/deck/outline.js`, 'utf8'), half = new Function(`return ${o.slice(o.indexOf('Object.freeze({'), o.indexOf('});') + 2)}`)(), style = fs.readFileSync(`${here}/end.html`, 'utf8').match(/<style>([\s\S]*?)<\/style>/)[1];
const rows = fs.readFileSync(process.argv[3], 'utf8').trim().split('\n').map(l => JSON.parse(l)), all = [], seen = new Set(), n = {}, total = {};
const at = (row, m) => { for (let k = 1; k < row.length; k++) { const d = Math.hypot(row[k].f - row[k - 1].f, row[k].r - row[k - 1].r); if (m <= d || k === row.length - 1) { const u = Math.min(1, m / d); return { f: row[k - 1].f + (row[k].f - row[k - 1].f) * u, r: row[k - 1].r + (row[k].r - row[k - 1].r) * u }; } m -= d; } };
const causeOf = (s) => (!['bend', 'start'].includes(s.what) ? 'turn' : s.past - s.m > 40 ? 'far' : s.toM - s.past < 4 ? 'point' : 'tight');
rows.sort((a, b) => (b.set === 'new R-9' && b.no === 12) - (a.set === 'new R-9' && a.no === 12));
for (const r of rows) for (const s of r.searches) { if (s.ok) continue; const c = causeOf(s); total[c] = (total[c] ?? 0) + 1; if (c === 'turn' || s.isBackward) continue; const key = c + r.key; if (seen.has(key) || (n[c] ?? 0) >= 10) continue; seen.add(key); n[c] = (n[c] ?? 0) + 1;
  const who = Object.entries(Object.entries(s.joins).reduce((o, [k, v]) => ({ ...o, [k]: (o[k] ?? 0) + v }), { ...s.blocked })).sort((p, q) => q[1] - p[1]).slice(0, 4);
  all.push({ cause: c, set: r.set, no: r.no, id: r.id, type: r.type, half: r.half, from: r.from, to: r.to, jets: r.jets, row: s.row, now: r.way, aim: at(s.row, s.past), end: at(s.row, s.toM), aheadM: s.past - s.m, roomM: s.toM - s.past, times: r.searches.filter(x => x.key === s.key).length, want: s.want, search: { from: s.from, n: s.looks, aims: s.aims, seen: s.seen, who }, looks: s.more.looks, more: s.more.legs ?? null }); }
const order = ['far', 'point', 'tight']; all.sort((a, b) => order.indexOf(a.cause) - order.indexOf(b.cause));
let h = fs.readFileSync(`${here}/stuck-steps.html`, 'utf8'); const r = (a, b) => { if (h.split(a).length !== 2) throw Error(`${a.slice(0, 60)} ${h.split(a).length - 1}`); h = h.replace(a, () => b); }, cut = (a, b, by) => { const i = h.indexOf(a), j = h.indexOf(b, i); if (i < 0 || j < 0) throw Error(a); h = h.slice(0, i) + by + h.slice(j); };
r('<title>Where the way gets stuck</title>', '<title>Searches that find nothing</title>');
cut('const TITLE =', 'function tell()', `const TITLE = { line: 'The line', search: 'The search that finds nothing', more: 'The same with 20 times the looks', now: 'The way it gets in the end' }, CAUSE = { far: 'Has to get much too far', point: 'Has to end on one point between two bends', tight: 'Really tight' };
function say(s) {
  const z = a.search;
  if (s.t === 'line') return ['The line the jet should follow. It starts at the white jet and ends at the green one.', []];
  if (s.t === 'search') return [{ far: 'It starts at the red dot and only counts as done at the blue ring. That is far too much for one search.', point: 'It starts at the red dot, goes round the bend and has to be exactly on the blue ring again, because the next bend begins there.', tight: 'It starts at the red dot and has to be back on the line anywhere behind the blue ring.' }[a.cause], [\`From the start of the search to the ring: \${a.aheadM.toFixed(0)} m\`, ...(a.cause === 'far' ? [] : [\`Room behind the ring: \${a.roomM.toFixed(0)} m\`]), \`\${z.n} places looked at (yellow), nothing found\`, ...(a.times > 1 ? [\`This same search runs \${a.times} times for this tow\`] : []), ...z.who.map(([w, n]) => \`\${n} times in the way: \${who(w)}\`)]];
  if (s.t === 'more') return a.more ? [\`With more looks it finds a way, after \${a.looks}. It stops at 300.\`, []] : [\`Still nothing after \${a.looks} looks.\`, []];
  return ['Found by another line or another turn.', []];
}
`);
r("$('sum').textContent = `Stuck at the ${a.side}`;", "$('sum').textContent = CAUSE[a.cause];");
r('<i style="background:${BLUE}"></i>turn round<br><i style="background:#fff"></i>solved<br>', '<i style="background:${RED}"></i>red dot: the search starts here<br><i style="background:${BLUE}"></i>blue ring: it has to get here<br><i style="background:#ffd36b"></i>places it looked at<br>');
cut("  if (s.t !== 'line' && s.t !== 'now' && !(s.t === 'more'", "  if (s.t === 'search') {", '');
r("dot(a.search.from, 7, RED); }", "ghost(a.search.from, RED, 2); dot(a.search.from, 7, RED); dot(a.aim, 10, BLUE); dot(a.aim, 6, '#10171c'); }");
r("...(x.now ? [{ t: 'now' }] : [])];", "...(x.now ? [{ t: 'now' }] : [])];"); r("{ t: 'piece' }, ...(x.before ? [{ t: 'done' }] : []), ", '');
r("$('ask').innerHTML = D.all.map((x, k) => `<option value=\"${k}\">${x.set} tow ${x.no}: ${NAME[x.type]} ${x.id} (${x.more ? 'gave up early' : 'nothing found'})</option>`).join('');", "$('ask').innerHTML = Object.keys(CAUSE).map(q => `<optgroup label=\"${CAUSE[q]}\">${D.all.map((x, k) => (x.cause === q ? `<option value=\"${k}\">${x.set} tow ${x.no}: ${NAME[x.type]} ${x.id}</option>` : '')).join('')}</optgroup>`).join('');");
fs.writeFileSync(`${here}/deck-search.html`, h.replace('/*STYLE*/', () => style).replace('/*DATA*/null', () => JSON.stringify({ half, all })).replace('<!--PAINT-->', () => String(paint(cm, cm, K)))); console.log(all.length, n, total);
