// node trace.mjs LOG [clear]: draws SHOW-air's path on the F10 map: first the points airhelo.mjs printed, then live every 3 s. `clear` removes the lines.
import { readFileSync } from 'node:fs';
import { connect } from './dcs.mjs';
import { nap } from './stage.mjs';
const d = connect(), BASE = 88000, MAX = 200;
if (process.argv[3] === 'clear') { await d.mission(`for i=${BASE},${BASE + MAX} do trigger.action.removeMark(i) end return net.lua2json({})`); process.exit(0); }
const HER = `local u for _,g in ipairs(coalition.getGroups(2)) do for _,x in ipairs(g:getUnits()) do if x:getTypeName()=="CVN_72" then u=u or x end end end local p=u:getPosition() `;
let n = 0;
const line = (from, to) => d.mission(HER + `local function P(f,r) return {x=p.p.x+p.x.x*f+p.z.x*r,y=30,z=p.p.z+p.x.z*f+p.z.z*r} end trigger.action.lineToAll(-1,${BASE + n++},P(${from}),P(${to}),{1,0,0,1},1) return net.lua2json({})`);
const old = [...readFileSync(process.argv[2], 'utf8').matchAll(/^\d+ s (-?\d+) (-?\d+) alt/gm)].map(m => [+m[1], +m[2]]);
for (let i = 1; i < old.length; i++) await line(old[i - 1], old[i]);
let last = old.at(-1);
for (let i = 0; i < 60 && n < MAX; i++) {
  const h = await d.mission(HER + 'local w=Unit.getByName("SHOW-air-1") if not w then return net.lua2json({gone=true}) end local a=w:getPoint() local dx,dz=a.x-p.p.x,a.z-p.p.z return net.lua2json({f=math.floor(dx*p.x.x+dz*p.x.z),r=math.floor(dx*p.z.x+dz*p.z.z),alt=math.floor(a.y),air=w:inAir()})');
  const o = typeof h === 'string' ? JSON.parse(h) : h;
  if (o.gone) { console.log('gone'); break; }
  if (i % 4 === 0) console.log('now', o.f, o.r, o.alt, o.air);
  if (last) await line(last, [o.f, o.r]);
  last = [o.f, o.r];
  await nap(3000);
}
console.log('drawn', n, 'points before', old.length);
process.exit(0);
