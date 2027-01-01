// node under.mjs: a soldier in the sea ahead of the bow; the carrier sails over him; under the middle of her deck a load is put on him.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2] });
const drop = what => s.mission(`local o=StaticObject.getByName("SHOW-${what}-load") if o then o:destroy() end local g=Group.getByName("SHOW-${what}") if g then g:destroy() end return net.lua2json({})`);
for (const n of ['probe', 'under']) { await s.hook(`S.movers.${n}=nil return "dropped"`); await drop(n); }
console.log(await s.mission(`local x,z=P(260,0) coalition.addGroup(u:getCountry(),Group.Category.GROUND,{name="SHOW-under",task="Ground Nothing",x=x,y=z,units={{name="SHOW-under-1",type="Soldier M4",x=x,y=z,heading=0,skill="Average"}}}) local w=Unit.getByName("SHOW-under-1") pcall(function() w:getGroup():getController():setOnOff(false) end) local f,r=F(w:getPoint()) return net.lua2json({f=f,r=r,y=w:getPoint().y})`));
const where = () => s.mission('local w=Unit.getByName("SHOW-under-1") if not w then return net.lua2json({gone=true}) end local f,r=F(w:getPoint()) return net.lua2json({f=f,r=r,y=w:getPoint().y,id=tonumber(w:getID()),obj=w.id_})');
const { execSync } = await import('node:child_process');
execSync('timeout 100 node sail.mjs 8', { stdio: 'inherit' });
let m;
for (let i = 0; i < 150; i++) { m = await where(); if (m.gone || m.f <= 15) break; await nap(700); }
console.log('soldier now', JSON.stringify(m));
if (!m.gone && m.f > -60) {
  console.log(await s.mission(`coalition.addStaticObject(u:getCountry(),{name="SHOW-under-load",type="Cargo06",shape_name="M92_Cargo06",category="Fortifications",x=p.p.x,y=p.p.z,heading=0,linkUnit=${m.id},linkOffset=true,offsets={x=0,y=0,angle=0}}) local o=StaticObject.getByName("SHOW-under-load") local w=Unit.getByName("SHOW-under-1") return net.lua2json({load=o and o:getPoint().y, man=w:getPoint().y, ride=o and o:getPoint().y-w:getPoint().y})`));
}
execSync('timeout 100 node sail.mjs 0', { stdio: 'inherit' });
process.exit(0);
