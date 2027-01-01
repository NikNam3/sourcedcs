// node ride.mjs: how high a static rides on the hidden truck, by where on the truck it is put. Measured on the server.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [-48, -14], jet: 'CRCDECK-CVN72-310' });
const t = await s.vehicle('m', 'P20_drivable', s.spot());
await nap(3000);
const ways = { plain: '', 'alt +0.5': 'alt=w:getPoint().y+2.93,', 'offsets.z 0.5': 'z', 'offsets.y 0.5 as height': 'h', 'heightOffset': 'heightOffset=0.5,' };
for (const [way, f] of Object.entries(ways)) {
  await s.mission(`local w=Unit.getByName("SHOW-m-1") local o=StaticObject.getByName("SHOW-try") if o then o:destroy() end
coalition.addStaticObject(u:getCountry(),{name="SHOW-try",type="AS32-31A",category="ADEquipment",heading=0,x=p.p.x,y=p.p.z,${f.length > 1 ? f : ''}linkUnit=${t.unit},linkOffset=true,offsets={x=0,y=0,angle=0${f === 'z' ? ',z=0.5' : ''}${f === 'h' ? ',alt=0.5,height=0.5' : ''}}}) return net.lua2json({})`);
  await nap(800);
  console.log(way.padEnd(24), await s.mission('local w=Unit.getByName("SHOW-m-1") local o=StaticObject.getByName("SHOW-try") if not o then return "none" end return string.format("%.2f", o:getPoint().y-w:getPoint().y)'));
}
await s.clear();
process.exit(0);
