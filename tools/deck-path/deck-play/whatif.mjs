// node whatif.mjs <saved run>   the run played again from its decisions, then with single decisions changed
import fs from 'node:fs'; import * as A from './game-test.mjs'; const d = JSON.parse(fs.readFileSync(process.argv[2])), deck = JSON.parse(fs.readFileSync(new URL('decks.json', import.meta.url))).find(x => x.name === d.deck && x.set === d.set), m = (x) => `${Math.floor(x / 60)}:${String(Math.round(x % 60)).padStart(2, '0')}`;
function play(name, change = (x) => x, sends = null, show = false) {
  const s = A.create(deck); s.isAuto = false; let list = change(d.decisions.map((x, i) => ({ ...x, i }))).sort((a, b) => a.s - b.s || a.i - b.i); const bad = [];
  if (sends) list = list.filter(x => !/down$/.test(x.goal));
  while (!A.isDone(s) && s.now < 1500) {
    while (list.length && list[0].s <= s.now) { const x = list[0]; let ok = true; if (x.goal === 'job taken back') { const t = s.tugs[x.tug - 1]; A.drop(s, x.tug, Boolean(t.next)); } else if (/first/.test(x.goal)) { const t = s.tugs[x.tug - 1]; A.first(s, x.tug, t.run?.id !== x.id); } else if (/down$/.test(x.goal)) A.send(s, x.goal.split(' ')[1]);
      else { const t = s.tugs[x.tug - 1]; if (t.next) break; const no = x.goal.split(' ')[1], g = x.goal === 'aside' ? { kind: 'ASIDE', to: x.to } : x.goal.startsWith('elevator') ? { kind: 'LIFT', no, to: x.to ?? A.goalsOf(s, x.id).find(q => q.kind === 'LIFT' && q.no === no)?.to } : { kind: 'PLACE', no: Number(no), to: s.places[Number(no)] }; ok = g.to && A.give(s, x.tug, x.id, g); } if (!ok) bad.push(x.id); list.shift(); }
    if (sends) for (const no of A.NOS) { const q = A.load(s, no); if (q.canGo && q.isReady && !s.lifts[no].isSent && sends(no, q.ids, s)) A.send(s, no); }
    A.step(s);
  }
  console.log(name.padEnd(58), A.isDone(s) ? m(s.endS) : `NOT DONE: ${s.tugs.filter(t => t.run).map(t => `${t.run.id} ${t.run.wait}`)} left ${A.left(s).places.length}/${A.left(s).below}`, '| rides', s.rides.map(r => `${r.no} ${m(r.s)} ${r.ids.join('+')}`).join(', '), bad.length ? `bad ${bad}` : ''); if (show) for (const j of s.done.filter(x => x.callS > 250)) console.log('   ', j.id, 'tug', j.tug, 'call', m(j.callS), 'bar', m(j.hookS), 'go', m(j.goS), 'there', m(j.thereS)); return s;
}
const at = (id, goal, x) => (l) => l.map(q => (q.id === id && q.goal === goal && (x.after === undefined || q.s >= x.after) ? { ...q, ...x.to } : q)), both = (...f) => (l) => f.reduce((a, b) => b(a), l);
play('as you played it'); const no400 = (l) => l.filter(q => !(q.id === '400' && q.s < 440) && q.goal !== 'job taken back');
for (const s of [490, 470, 460]) play(`last two called at ${m(s)}`, both(no400, at('400', 'place 11', { to: { s } }), at('405', 'place 10', { to: { s } })), null, s === 460);
const quick = both(no400, (l) => l.map(q => (q.id === '316' && q.goal === 'elevator 4' ? { ...q, tug: 1, s: 274 } : q.id === '316' ? { ...q, tug: 1, s: 275 } : q.id === '310' ? { ...q, tug: 3, s: 354 } : q)));
play('316 called at 4:34 by tug 1, 310 after it', quick, (no, ids) => ids.length === 2 || ids.includes('316'));
for (const s of [430, 400, 380]) play(`  and the last two called at ${m(s)}`, both(quick, at('400', 'place 11', { to: { s } }), at('405', 'place 10', { to: { s } })), (no, ids) => ids.length === 2 || ids.includes('316'), s === 380);
