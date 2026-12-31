// node build-near-steps.mjs <repo directory> <near-steps.cjs output, each with now.why>   writes deck-near.html
import fs from 'node:fs'; import path from 'node:path';
const repo = path.resolve(process.argv[2]), here = import.meta.dirname, { paint } = await import(`${repo}/crc-desktop/app/public/js/panels/ship/deck/deck-paint-nimitz.js`), K = 10, cm = (v) => +(v * K).toFixed(1), o = fs.readFileSync(`${repo}/crc-sync/src/flight/ship/deck/outline.js`, 'utf8'), half = new Function(`return ${o.slice(o.indexOf('Object.freeze({'), o.indexOf('});') + 2)}`)(), style = fs.readFileSync(`${here}/end.html`, 'utf8').match(/<style>([\s\S]*?)<\/style>/)[1];
const all = JSON.parse(fs.readFileSync(process.argv[3], 'utf8')).map(({ now, ...a }) => ({ ...a, is: now, row: now.line, more: now.legs }));
let h = fs.readFileSync(`${here}/stuck-steps.html`, 'utf8'); const r = (a, b) => { if (h.split(a).length !== 2) throw Error(`${a.slice(0, 60)} ${h.split(a).length - 1}`); h = h.replace(a, () => b); }, cut = (a, b, by) => { const i = h.indexOf(a), j = h.indexOf(b, i); if (i < 0 || j < 0) throw Error(a); h = h.slice(0, i) + by + h.slice(j); };
r('<title>Where the way gets stuck</title>', '<title>Ways closer than 0.5 m</title>');
cut('const TITLE =', 'function tell()', `const TITLE = { line: 'The line', is: 'The way', near: 'The closest spot' };
const WHY = { slack: 'Straight piece: only the line was checked, and that check lets 5 cm pass', ends: 'Straight piece: near its end, the nose and tail were not checked', crooked: 'Straight piece: the jet stands up to 1° crooked on it, and that was not checked', turn: 'Turn: checked every half metre, and it is closer in between' };
function say(s) {
  if (s.t === 'line') return ['The line the way follows.', []];
  const w = a.is, parts = \`\${w.parts.filter(p => p.is).length} searched pieces, \${w.parts.filter(p => !p.is).length} by curves along the line\`;
  if (s.t === 'near') return [\`\${NAME[a.type]} \${a.id} passes \${who(w.near.who)} here.\`, [\`Gap: \${w.near.m.toFixed(2)} m, at least 0.50 m wanted\`, WHY[w.why]]];
  return ['Yellow pieces were searched, white ones follow the line by curves.', [parts, \`Closest: \${w.near.m.toFixed(2)} m to \${who(w.near.who)}\`]];
}
`);
r("$('sum').textContent = `Stuck at the ${a.side}`;", "$('sum').textContent = '';");
cut("$('key').innerHTML", "$('steps').innerHTML", "$('key').innerHTML = `<i style=\"background:${LINE}\"></i>line<br><i style=\"background:#fff\"></i>by curves<br><i style=\"background:#ffd36b\"></i>searched<br><i style=\"background:${RED}\"></i>closest spot`;\n  ");
cut("$('steps').innerHTML", "$('back').disabled", "$('steps').innerHTML = a.steps.map((x, k) => `<button class=\"step\" data-step=\"${k}\" aria-pressed=\"${k === at}\"><span>${k + 1}</span>${TITLE[x.t]}<span>${x.t === 'near' ? a.is.near.m.toFixed(2) + ' m' : ''}</span></button>`).join(''); ");
r("const hit = s.t === 'search' ? a.search.who.map(x => x[0]) : [];", "const w0 = a.is, hit = s.t === 'line' ? [] : [w0.near.who];");
cut("  if (s.t !== 'now') { line(a.row", "  tag(a.from, 'start'", `  line(a.row, LINE, 2.5); a.row.slice(1, -1).forEach(p => { dot(p, 6, '#10171c'); dot(p, 4, LINE); });
  if (s.t !== 'line') { for (const p of w0.parts) line(p.l, p.is ? '#ffd36b' : '#fff', 4); if (s.t !== 'near') w0.legs.flat().forEach((p, i) => { if (i % 5 === 0) ghost(p, '#ffffff38', 1); }); ghost(w0.near.at, RED, 3); }
`);
r("const show = (k) => { at = Math.max(0, Math.min(a.steps.length - 1, k)); tell(); draw(); }", "const close = () => { const p = a.is.near.at, k = Math.min(c.clientWidth, c.clientHeight) / 42; view = { k, f: p.f - c.clientWidth / k / 2, r: p.r - c.clientHeight / k / 2 }; }, show = (k) => { const old = a.steps[at].t; at = Math.max(0, Math.min(a.steps.length - 1, k)); if (a.steps[at].t === 'near') close(); else if (old === 'near') fit(); tell(); draw(); }");
r("stop(); a = D.all[k];", "stop(); a = D.all[k]; at = 0;");
cut("for (const x of D.all) x.steps =", "const close", "for (const x of D.all) x.steps = [{ t: 'line' }, { t: 'is' }, { t: 'near' }];\n");
r("${NAME[x.type]} ${x.id} (${x.more ? 'gave up early' : 'nothing found'})", "${NAME[x.type]} ${x.id} (${x.is.near.m.toFixed(2)} m)"); r('id="fit">Last step', 'id="fit">Whole deck');
fs.writeFileSync(`${here}/deck-near.html`, h.replace('/*STYLE*/', () => style).replace('/*DATA*/null', () => JSON.stringify({ half, all })).replace('<!--PAINT-->', () => String(paint(cm, cm, K)))); console.log(all.length);
