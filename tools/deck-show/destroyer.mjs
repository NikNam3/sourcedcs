// node destroyer.mjs [remove]: a destroyer 5 NM off the carrier's starboard beam, same heading; it sends up signal flares and one illumination flare.
import { connect } from './dcs.mjs';
import { nap } from './stage.mjs';
const d = connect();
const HER = `local u for _,g in ipairs(coalition.getGroups(2)) do for _,x in ipairs(g:getUnits()) do if x:getTypeName()=="CVN_72" then u=u or x end end end local p=u:getPosition() `;
const note = (t, s) => d.mission(`trigger.action.outText(${JSON.stringify(t)},${s}) return net.lua2json({})`);
if (process.argv[2] === 'remove') { await d.mission('local g=Group.getByName("SHOW-dd") if g then g:destroy() end return net.lua2json({})'); process.exit(0); }
console.log('made', await d.mission(HER + `local x,z=p.p.x+p.z.x*9260,p.p.z+p.z.z*9260 local h=math.atan2(p.x.z,p.x.x)
coalition.addGroup(u:getCountry(),Group.Category.SHIP,{name="SHOW-dd",units={{name="SHOW-dd-1",type="USS_Arleigh_Burke_IIa",x=x,y=z,heading=h}},route={points={{x=x,y=z,type="Turning Point",action="Turning Point",speed=0}}}})
return net.lua2json({ok=Unit.getByName("SHOW-dd-1")~=nil})`));
await note('DESTROYER 5 NM off the STARBOARD beam. In 15 s it sends up signal flares, then one bright flare.', 20);
await nap(15000);
const at = 'local w=Unit.getByName("SHOW-dd-1") local a=w:getPoint() ';
for (const colour of ['Green', 'Green', 'Red', 'Red', 'White', 'White']) {
  await note(`Signal flare: ${colour}`, 5);
  await d.mission(at + `trigger.action.signalFlare({x=a.x,y=a.y+25,z=a.z},trigger.flareColor.${colour},0) return net.lua2json({})`);
  await nap(6000);
}
await note('Now the bright illumination flare, high above the destroyer.', 15);
await d.mission(at + 'trigger.action.illuminationBomb({x=a.x,y=a.y+600,z=a.z},1000000) return net.lua2json({})');
process.exit(0);
