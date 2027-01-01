// node stopface.mjs: the quarter turn while walking; shortly before the end the server is told that he already faces the way he walks.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
import { some } from './features/people.mjs';
const s = await openStage(connect(), { at: [0, -4], jet: 'CRCDECK-CVN72-310' });
const [m] = await some(s, 1);
await s.hook('S.f2=S.f2 or package.loadlib(lfs.writedir()..[[Scripts\\SourceGround\\showface2.dll]],"luaopen_trial")() return tostring(S.f2 ~= nil)');
// the first walk is long when he is far away: wait until he is really there
const there = async ([f, r]) => { for (let i = 0; i < 900; i++) { const p = (await s.men())[m.k]; if (Math.hypot(p.f - f, p.r - r) < 0.3) break; await nap(200); } await nap(2000); };
for (const [name, near] of [['A: told 1 m before the end', 1.0], ['B: told just before the end', 0.35], ['C: told as he arrives', 0.08]]) {
  await s.note('(walking into position: not counted)', 8); await s.walk(m.k, s.spot(-6, 2), 0); await there(s.spot(-6, 2));
  await s.note(`NOW ${name}: watch the STOP`, 10);
  await s.walk(m.k, s.spot(6, 2), 0); await nap(3000);
  const at = (await s.men())[m.k], to = [at.f, at.r + 6], [tf, tr] = to;
  await s.walk(m.k, to, 90);
  let d = 9;
  for (let i = 0; i < 150 && d > near; i++) { const p = (await s.men())[m.k]; d = Math.hypot(p.f - tf, p.r - tr); await nap(40); }
  console.log(name, 'at', d.toFixed(2), 'm:', await s.hook(`return S.f2.face(${s.ids.obj},${m.k},${-Math.PI / 2},1,${tf},20.149,${tr})`));
  await nap(6000);
  const q = (await s.men())[m.k]; console.log('  ended f', q.f, 'r', q.r, 'wanted', tf, tr);
}
process.exit(0);
