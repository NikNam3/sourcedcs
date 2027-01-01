// node variants.mjs: ways to attach a mod's static to a hidden truck, each measured on the server.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [-70, -14], jet: 'CRCDECK-CVN72-310' });
const t = await s.vehicle('v', 'P20_drivable', s.spot());
await nap(2000);
const ways = {
  'x,y of the truck': 'x=w:getPoint().x,y=w:getPoint().z,linkUnit=tonumber(w:getID()),linkOffset=true,offsets={x=0,y=0,angle=0}',
  'no offsets': 'x=w:getPoint().x,y=w:getPoint().z,linkUnit=tonumber(w:getID())',
  'offset 0.5 m': 'x=w:getPoint().x,y=w:getPoint().z,linkUnit=tonumber(w:getID()),linkOffset=true,offsets={x=0.5,y=0.5,angle=0}',
  'shape name given': 'shape_name=T,x=w:getPoint().x,y=w:getPoint().z,linkUnit=tonumber(w:getID()),linkOffset=true,offsets={x=0,y=0,angle=0}',
  'deck height given': 'x=w:getPoint().x,y=w:getPoint().z,alt=p.p.y+20.15,linkUnit=tonumber(w:getID()),linkOffset=true,offsets={x=0,y=0,z=0,angle=0}',
  'linked to the ship, at the truck': 'x=w:getPoint().x,y=w:getPoint().z,linkUnit=u:getID(),linkOffset=true,offsets={x=' + s.spot()[0] + ',y=' + s.spot()[1] + ',angle=0}',
};
let n = 0;
for (const type of ['ERO_MD1_TowBar']) for (const [way, fields] of Object.entries(ways)) {
  const made = await s.mission(`local T=${JSON.stringify(type)} local w=Unit.getByName("SHOW-v-1") local old=StaticObject.getByName("SHOW-try") if old then old:destroy() end
local ok,e=pcall(coalition.addStaticObject,u:getCountry(),{name="SHOW-try",type=T,category="Fortifications",heading=0,${fields}}) return net.lua2json({ok=ok,e=tostring(e)})`);
  n++; await s.note(`TOW BAR try ${n}: ${way}`, 14);
  await nap(15000);
  const at = await s.mission('local w=Unit.getByName("SHOW-v-1") local o=StaticObject.getByName("SHOW-try") if not o then return net.lua2json({none=true}) end local a,b=w:getPoint(),o:getPoint() return net.lua2json({apart=math.sqrt((a.x-b.x)^2+(a.z-b.z)^2), height=b.y})');
  console.log(type.padEnd(16), way.padEnd(34), at.none ? `not made ${made.e}` : `apart ${at.apart.toFixed(2)} m, height ${at.height.toFixed(1)}`);
  await s.mission('local o=StaticObject.getByName("SHOW-try") if o then o:destroy() end return net.lua2json({})');
}
await s.clear();
process.exit(0);
