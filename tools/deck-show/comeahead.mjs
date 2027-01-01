// node signals.mjs: a crewman stands 16 m ahead of the pilot's nose, faces them and gives six signals. Catapult crews off meanwhile.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const d = connect();
const s = await openStage(d, { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
const me = await s.mission(`local yaw=math.atan2(p.x.z,p.x.x) for side=0,2 do for _,w in ipairs(coalition.getPlayers(side)) do local q=w:getPosition() local dx,dz=q.p.x-p.p.x,q.p.z-p.p.z
 return net.lua2json({f=dx*math.cos(yaw)+dz*math.sin(yaw), r=-dx*math.sin(yaw)+dz*math.cos(yaw), h=math.deg(math.atan2(q.x.z,q.x.x)-yaw)}) end end return net.lua2json({})`);
if (me.f === undefined) { console.log('nobody in a jet'); process.exit(1); }
const a = (me.h * Math.PI) / 180, to = [me.f + 16 * Math.cos(a), me.r + 16 * Math.sin(a)], face = (((me.h + 180) % 360) + 360) % 360;
console.log('jet f', me.f.toFixed(1), 'r', me.r.toFixed(1), 'nose', me.h.toFixed(0), '| man to', to.map(x => x.toFixed(1)));
if (Math.abs(to[1]) > 34 || Math.abs(to[0]) > 150) { console.log('that place is off the deck'); process.exit(1); }
const men = await s.men();
const dist = m => Math.hypot(m.f - to[0], m.r - to[1]);
const pool = men.filter(m => m.name.startsWith('yellow'));
const m = (pool.length ? pool : men).sort((x, y) => dist(x) - dist(y))[0];
console.log('man', m.k, m.name, 'is', dist(m).toFixed(0), 'm away');
try {
  for (let c = 0; c < 4; c++) { await s.hook(`return S.d.assign(${s.ids.obj},${c},0,1)`); await s.hook(`return S.d.crew(${s.ids.obj},${c},0)`); }
  await s.note('A yellow shirt is coming to your nose. The signals start when he stands.', 15);
  await s.walk(m.k, to, face);
  for (let i = 0; i < 600 && dist((await s.men())[m.k]) > 0.3; i++) await nap(300);
  await nap(3000);
  console.log(await s.hook('S.f3=S.f3 or package.loadlib(lfs.writedir()..[[Scripts\\\\SourceGround\\\\showsign.dll]],"luaopen_trial")() return tostring(S.f3 ~= nil)'));
  // [words, signal, starts s from now, ends s from now, speed]
  for (const [word, g, t0, t1, scale] of [['A: as before', 0, 0, 3, 1], ['B: started part-way, as DCS does', 0, -0.88, 3, 1], ['C: longer', 0, -0.88, 8, 1], ['D: half speed', 0, 0, 6, 0.5], ['E: double speed', 0, 0, 6, 2], ['F: started well before', 0, -2, 6, 1]]) {
    await s.note(`COME AHEAD ${word}`, 9); console.log(word, '|', await s.hook(`return S.f3.sign(${s.ids.obj},${m.k},${g},1,${t0},${t1},${scale})`)); await nap(10000);
  }
} finally {
  for (let c = 0; c < 4; c++) await s.hook(`return S.d.crew(${s.ids.obj},${c},1)`);
  console.log('catapult crews on again');
}
process.exit(0);
