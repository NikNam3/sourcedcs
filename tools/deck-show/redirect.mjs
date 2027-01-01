// node redirect.mjs: a crewman walks toward the bow and, without having stopped, is sent off to the right: once gently, once at a quarter turn.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
import { some } from './features/people.mjs';
const s = await openStage(connect(), { at: [-48, -14], jet: 'CRCDECK-CVN72-310' });
const [m] = await some(s, 1);
for (const [name, deg, end] of [['A: as before', 90, 90], ['B: end facing flipped', 90, -90], ['C: end facing the bow', 90, 0]]) {
  await s.note('(walking into position: not counted)', 8); await s.walk(m.k, s.spot(-6, 2), 0); await nap(13000);
  await s.note(`NOW ${name}: watch the STOP`, 10);
  await s.walk(m.k, s.spot(6, 2), 0); await nap(3000);
  const at = (await s.men())[m.k], a = (deg * Math.PI) / 180, to = [at.f + 6 * Math.cos(a), at.r + 6 * Math.sin(a)];
  await s.walk(m.k, to, end);
  console.log(name, 'redirected at f', at.f, 'r', at.r);
  await nap(10000);
}
process.exit(0);
