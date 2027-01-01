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
  const from = [me.f - 22, me.r - 18 * Math.sign(me.r)], far = [me.f + 22, from[1]];
  const at = async () => (await s.men())[m.k];
  const there = async p => { for (let i = 0; i < 600; i++) { const q = await at(); if (Math.hypot(q.f - p[0], q.r - p[1]) < 0.3) break; await nap(300); } await nap(2000); };
  await s.note('He goes to his start: not counted yet', 10); await s.walk(m.k, from, 0); await there(from);
  const go = async (word, to, deg) => {
    await s.note(word, 12); await s.walk(m.k, to, deg); await nap(3000); const p = await at(); await nap(4000); const q = await at();
    console.log(word, (Math.hypot(q.f - p.f, q.r - p.r) / 4).toFixed(2), 'm/s on the server'); await there(to);
  };
  await go('1: WALK', far, 0);
  try { console.log(await s.hook(`return S.d.pace(${s.ids.obj},${m.k},3.8)`)); await go('2: RUN', from, 180); }
  finally { console.log(await s.hook(`return S.d.pace(${s.ids.obj},${m.k},0)`)); }
} finally {
  for (let c = 0; c < 4; c++) await s.hook(`return S.d.crew(${s.ids.obj},${c},1)`);
  console.log('catapult crews on again');
}
process.exit(0);
