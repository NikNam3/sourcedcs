// node face.mjs: a man facing the bow sets off toward the island, three ways: as before, and with the server told beforehand which way he faces (+90 or -90).
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
import { some } from './features/people.mjs';
const s = await openStage(connect(), { at: [-48, -14], jet: 'CRCDECK-CVN72-310' });
const [m] = await some(s, 1);
console.log('loaded', await s.hook('S.f2=S.f2 or package.loadlib(lfs.writedir()..[[Scripts\\SourceGround\\showface2.dll]],"luaopen_trial")() return tostring(S.f2 ~= nil)'));
for (const [name, h] of [['B: half told', -Math.PI / 4], ['C: three quarters told', -3 * Math.PI / 8], ['D: all told', -Math.PI / 2]]) {
  await s.note('(walking into position: not counted)', 8); await s.walk(m.k, s.spot(-3, 2), 0); await nap(11000); await s.walk(m.k, s.spot(0, 2), 0); await nap(9000);
  await s.note(`NOW ${name}: how long is the pause?`, 10);
  const [f, r] = s.spot(0, 5), p = (await s.men())[m.k];
  console.log(name, await s.hook(`local said=${h === null ? '"-"' : `S.f2.face(${s.ids.obj},${m.k},${h},1,${p.f},20.149,${p.r})`} return said.." | "..S.d.walk(${s.ids.obj},${m.k},${f},${r},${Math.PI / 2},1,0)`));
  await nap(11000);
  const q = (await s.men())[m.k]; console.log('  arrived at f', q.f, 'r', q.r, 'wanted', f, r);
}
process.exit(0);
