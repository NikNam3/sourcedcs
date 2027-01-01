// node combine.mjs: told his new facing, then a walk straight off to the right from standing; twice.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
import { some } from './features/people.mjs';
const s = await openStage(connect(), { at: [0, -4], jet: 'CRCDECK-CVN72-310' });
const [m] = await some(s, 1);
await s.hook('S.f2=S.f2 or package.loadlib(lfs.writedir()..[[Scripts\\SourceGround\\showface2.dll]],"luaopen_trial")() return tostring(S.f2 ~= nil)');
const me = async () => (await s.men())[m.k];
const there = async ([f, r]) => { for (let i = 0; i < 900; i++) { const p = await me(); if (Math.hypot(p.f - f, p.r - r) < 0.3) break; await nap(200); } await nap(2000); };
const home = s.spot(-6, 2), to = [home[0], home[1] + 6];
for (const name of ['first time', 'second time']) {
  await s.note('(walking into position: not counted)', 8); await s.walk(m.k, home, 0); await there(home);
  await s.note(`NOW ${name}: watch START and STOP`, 10);
  const p = await me();
  await s.hook(`return S.f2.face(${s.ids.obj},${m.k},${-Math.PI / 2},1,${p.f},20.149,${p.r})`);
  await s.walk(m.k, to, 90); await there(to); await nap(3000);
}
process.exit(0);
