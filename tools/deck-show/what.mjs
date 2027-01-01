import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [-70, -14], jet: 'CRCDECK-CVN72-310' });
const bar = await s.mission('local w=Unit.getByName("SHOW-bar-1") return net.lua2json({id=w and w.id_})');
const truck = await s.vehicle('cmp', 'P20_drivable', s.spot());
await nap(2000);
for (const [name, id] of [['tow bar', bar.id], ['truck', truck.id]]) {
  console.log(name, '| classes:', await s.hook(`return tostring(S.d.what(${id}))`));
  console.log(name, '| movement:', await s.hook(`return tostring(S.d.mode(${id}))`));
}
console.log(await s.mission(`local o={} for _,n in ipairs({"SHOW-bar-1","SHOW-cmp-1"}) do local w=Unit.getByName(n) local d=w:getDesc() local a={} for k in pairs(d.attributes) do a[#a+1]=k end
o[#o+1]=n.." speedMaxOffRoad="..tostring(d.speedMaxOffRoad).." speedMax="..tostring(d.speedMax).." category="..tostring(d.category).." attributes: "..table.concat(a,", ") end return table.concat(o,"\\n")`));
process.exit(0);
