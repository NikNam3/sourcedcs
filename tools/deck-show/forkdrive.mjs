// node forkdrive.mjs: the standing forklift drives three rounds, steering with its rear wheels (axles measured with tyres).
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const FRONT = 0.97, BACK = 0.53, RADIUS = 2.5, STRAIGHT = 4;
const s = await openStage(connect(), { at: [-17, 6], jet: 'CRCDECK-CVN72-310' });
await s.mission('for side=0,2 do for _,o in ipairs(coalition.getStaticObjects(side)) do if o:getName():find("^SHOW%-w%d") then o:destroy() end end end return net.lua2json({})');
const [id, lower, f, r, h] = (await s.hook('local m=S.movers.fork return m.id.." "..m.lower.." "..m.at[1].." "..m.at[2].." "..m.at[3]')).split(' ').map(Number);
let a = h, p = [f + FRONT * Math.cos(h), r + FRONT * Math.sin(h)];
const path = [p], step = d => { p = [p[0] + d * Math.cos(a), p[1] + d * Math.sin(a)]; path.push(p.map(v => Number(v.toFixed(3)))); };
for (let corner = 0; corner < 12; corner++) {
  for (let i = 0; i < STRAIGHT * 4; i++) step(0.25);
  const n = Math.round((RADIUS * Math.PI) / 2 / 0.25);
  for (let i = 0; i < n; i++) { a += Math.PI / 2 / n; step((RADIUS * Math.PI) / 2 / n); }
}
for (let i = 0; i < 8; i++) step(0.25);
await s.drive('fork', { id, lower }, path, { speed: 1.5, axles: [FRONT, BACK], rearSteer: true });
await nap(55000);
console.log(await s.hook('return "err "..tostring(S.err)'));
process.exit(0);
