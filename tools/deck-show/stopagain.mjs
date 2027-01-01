// node stopagain.mjs: does the stop flash without any turn, and does sending the same order again clear it after a turn?
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
import { some } from './features/people.mjs';
const s = await openStage(connect(), { at: [0, -4], jet: 'CRCDECK-CVN72-310' });
const [m] = await some(s, 1);
const me = async () => (await s.men())[m.k];
const there = async ([f, r]) => { for (let i = 0; i < 900; i++) { const p = await me(); if (Math.hypot(p.f - f, p.r - r) < 0.3) break; await nap(200); } await nap(2000); };
const home = s.spot(-6, 2);
for (const [name, how] of [['A: straight to the right, no turn at all', 'straight'], ['B: turn, then the same order again at once', 'soon'], ['C: turn, then the same order again near the end', 'late']]) {
  await s.note('(walking into position: not counted)', 8);
  if (how === 'straight') { await s.walk(m.k, home, 0); await there(home); const to = [home[0], home[1] + 6]; await s.note(`NOW ${name}: watch the STOP`, 10); await s.walk(m.k, to, 90); await there(to); }
  else {
    await s.walk(m.k, home, 0); await there(home);
    await s.note(`NOW ${name}: watch the STOP`, 10);
    await s.walk(m.k, [home[0] + 12, home[1]], 0); await nap(3000);
    const at = await me(), to = [at.f, at.r + 6];
    await s.walk(m.k, to, 90);
    if (how === 'soon') await nap(1200); else for (let i = 0; i < 100; i++) { const p = await me(); if (Math.hypot(p.f - to[0], p.r - to[1]) < 2) break; await nap(100); }
    await s.walk(m.k, to, 90); await there(to);
  }
  await nap(3000);
}
process.exit(0);
