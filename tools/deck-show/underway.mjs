// node underway.mjs: with the ship sailing, a yellow shirt walks to mid-deck, walks 20 m toward the bow, then gives two hand signals.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
const men = await s.men(), m = men.filter(x => x.name.startsWith('yellow')).sort((a, b) => Math.hypot(a.f, a.r) - Math.hypot(b.f, b.r))[0];
const there = async (f, r) => { for (let i = 0; i < 500; i++) { const p = (await s.men())[m.k]; if (Math.hypot(p.f - f, p.r - r) < 0.4) break; await nap(300); } await nap(2000); };
try {
  for (let c = 0; c < 4; c++) { await s.hook(`return S.d.assign(${s.ids.obj},${c},0,1)`); await s.hook(`return S.d.crew(${s.ids.obj},${c},0)`); }
  await s.note('UNDER WAY: one yellow shirt goes to mid-deck: not counted yet', 10);
  await s.walk(m.k, [0, 0], 0); await there(0, 0);
  await s.note('1) He walks 20 m toward the bow: smooth, straight, on the deck?', 15); await nap(2000);
  await s.walk(m.k, [20, 0], 0); await there(20, 0);
  await s.note('2) Hand signals: come ahead, then set brakes', 12); await nap(2000);
  console.log(await s.sign(m.k, 0)); await nap(6000); console.log(await s.sign(m.k, 3)); await nap(6000);
  const p = (await s.men())[m.k]; console.log('ends at', p.f, p.r, p.up);
} finally {
  for (let c = 0; c < 4; c++) await s.hook(`return S.d.crew(${s.ids.obj},${c},1)`);
}
process.exit(0);
