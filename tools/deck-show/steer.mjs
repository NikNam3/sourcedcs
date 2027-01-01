// node steer.mjs: the standing truck drives three rounds with rounded corners, steering with its front wheels (axles measured with tyres).
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const FRONT = 1.34, BACK = 0.97, RADIUS = 4, STRAIGHT = 4;
const s = await openStage(connect(), { at: [-17, 6], jet: 'CRCDECK-CVN72-310' });
await s.mission('for side=0,2 do for _,o in ipairs(coalition.getStaticObjects(side)) do if o:getName():find("^SHOW%-w%d") then o:destroy() end end end return net.lua2json({})');
const [id, lower, f, r, h] = (await s.hook('local m=S.movers.veh return m.id.." "..m.lower.." "..m.at[1].." "..m.at[2].." "..m.at[3]')).split(' ').map(Number);
let a = h, p = [f + FRONT * Math.cos(h), r + FRONT * Math.sin(h)];
const path = [p], step = d => { p = [p[0] + d * Math.cos(a), p[1] + d * Math.sin(a)]; path.push(p.map(v => Number(v.toFixed(3)))); };
for (let corner = 0; corner < 12; corner++) {
  for (let i = 0; i < STRAIGHT * 4; i++) step(0.25);
  const n = Math.round((RADIUS * Math.PI) / 2 / 0.25);
  for (let i = 0; i < n; i++) { a += Math.PI / 2 / n; step((RADIUS * Math.PI) / 2 / n); }
}
for (let i = 0; i < 8; i++) step(0.25);
await s.drive('veh', { id, lower }, path, { speed: 2, axles: [FRONT, BACK] });
await nap(70000);
console.log(await s.hook('return "err "..tostring(S.err)'));
process.exit(0);
