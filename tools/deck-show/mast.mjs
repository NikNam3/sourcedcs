// node mast.mjs: a free-standing mast in the sea where the soldier is, then the load on the soldier: does the load land on top of the mast? Is it still there without the mast?
import { connect } from './dcs.mjs';
const d = connect(), nap = ms => new Promise(r => setTimeout(r, ms));
const HEAD = `local u for _,g in ipairs(coalition.getGroups(2)) do for _,x in ipairs(g:getUnits()) do if x:getTypeName()=="CVN_72" then u=u or x end end end local p=u:getPosition() local x,z=p.p.x-20*p.x.x+60*p.z.x, p.p.z-20*p.x.z+60*p.z.z `;
const clean = () => d.mission('local g=Group.getByName("SCAF") if g then g:destroy() end for _,n in ipairs({"SCAF-1","SCAF-2","SCAF-mast"}) do local o=StaticObject.getByName(n) if o then o:destroy() end end return net.lua2json({})');
for (const [type, shape] of [['Comms tower M', 'tele_bash'], ['TV tower', 'tele_bash_m'], ['Warehouse', 'sklad']]) {
  await clean(); await nap(1500);
  await d.mission(HEAD + `coalition.addGroup(u:getCountry(),Group.Category.GROUND,{name="SCAF",task="Ground Nothing",x=x,y=z,units={{name="SCAF-1u",type="Soldier M4",x=x,y=z,heading=0,skill="Average"}}}) Unit.getByName("SCAF-1u"):getGroup():getController():setOnOff(false) return net.lua2json({})`);
  await nap(1500);
  await d.mission(HEAD + `coalition.addStaticObject(u:getCountry(),{name="SCAF-mast",type="${type}",shape_name="${shape}",category="Fortifications",x=x,y=z,heading=0}) return net.lua2json({})`);
  await nap(2000);
  console.log(type, await d.mission(HEAD + `local w=Unit.getByName("SCAF-1u") local q=w:getPoint() coalition.addStaticObject(u:getCountry(),{name="SCAF-2",type="Cargo06",shape_name="M92_Cargo06",category="Fortifications",x=q.x,y=q.z,heading=0,linkUnit=tonumber(w:getID()),linkOffset=true,offsets={x=0,y=0,angle=0}}) local o=StaticObject.getByName("SCAF-2") local m=StaticObject.getByName("SCAF-mast") return net.lua2json({mast=m~=nil, loadOverSoldier=o and o:getPoint().y-q.y})`));
}
await clean();
process.exit(0);
