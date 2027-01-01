// node aft.mjs: two men to the LSO platform (port, aft) and two to the wires; they stay there.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
import { rig } from './features/machines.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
const goals = [[-110, -30, 180], [-112, -30, 180], [-70, -3, 0], [-70, 3, 0]];
const men = await s.men(), taken = new Set();
const who = goals.map(([f, r]) => { const m = men.filter(x => !taken.has(x.k)).sort((a, b) => Math.hypot(a.f - f, a.r - r) - Math.hypot(b.f - f, b.r - r))[0]; taken.add(m.k); return m; });
for (let c = 0; c < 4; c++) { await s.hook(`return S.d.assign(${s.ids.obj},${c},0,1)`); await s.hook(`return S.d.crew(${s.ids.obj},${c},0)`); }
// a white box above each of the four, by which the human finds them
for (const [i, m] of who.entries()) {
  const box = await rig(s, `over${i}`, { type: 'Cargo06', shape: 'M92_Cargo06', category: 'Fortifications' }, [m.f, m.r], { base: 'Soldier M4' });
  await s.hook(`S.over("over${i}",{id=${box.id},man=${m.k},ship=${s.ids.obj},lower=${(box.lower - 3).toFixed(2)}}) return "marked"`);
}
await s.note('The four men with a white box overhead walk AFT: two to the port deck edge (LSO), two to the wires', 40);
for (const [i, [f, r, deg]] of goals.entries()) await s.walk(who[i].k, [f, r], deg);
let all;
for (let i = 0; i < 400; i++) { all = await s.men(); if (goals.every(([f, r], k) => Math.hypot(all[who[k].k].f - f, all[who[k].k].r - r) < 0.5)) break; await nap(500); }
for (const [k, m] of who.entries()) console.log(m.name, 'wanted', goals[k].slice(0, 2).join(' '), 'is', all[m.k].f, all[m.k].r, 'up', all[m.k].up);
await s.note('They have arrived', 15);
process.exit(0);
