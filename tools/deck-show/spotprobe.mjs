// node spotprobe.mjs: which field of a new helicopter picks its deck spot? Makes one per variant, reads where it stands, removes it.
import { connect } from './dcs.mjs';
import { nap } from './stage.mjs';
const d = connect();
const HER = `local u for _,g in ipairs(coalition.getGroups(2)) do for _,x in ipairs(g:getUnits()) do if x:getTypeName()=="CVN_72" then u=u or x end end end local p=u:getPosition() local function F(a) local dx,dz=a.x-p.p.x,a.z-p.p.z return math.floor(dx*p.x.x+dz*p.x.z),math.floor(dx*p.z.x+dz*p.z.z) end `;
const gone = () => d.mission('local g=Group.getByName("SHOW-probe") if g then g:destroy() end local g2=Group.getByName("SHOW-rescue") if g2 then g2:destroy() end return net.lua2json({})');
const variants = { plain: '', parking8: 'parking=8,', parking_id8: 'parking_id="8",', both8: 'parking=8,parking_id="8",', parking7: 'parking=7,parking_id="7",', at_spot: 'AT' };
for (const [name, field] of Object.entries(variants)) {
  await gone(); await nap(1500);
  const at = field === 'AT';
  const r = await d.mission(HER + `local id=u:getID() local f,r=${at ? '-94.8,32.2' : '0,0'} local x,z=p.p.x+p.x.x*f+p.z.x*r,p.p.z+p.x.z*f+p.z.z*r
coalition.addGroup(u:getCountry(),Group.Category.HELICOPTER,{name="SHOW-probe",task="Transport",route={points={{x=x,y=z,alt=20,alt_type="BARO",type="TakeOffParkingHot",action="From Parking Area Hot",speed=30,linkUnit=id,helipadId=id}}},
units={{name="SHOW-probe-1",type="SH-60B",skill="High",x=x,y=z,alt=20,alt_type="BARO",speed=0,${at ? '' : field}heading=math.atan2(p.x.z,p.x.x),payload={pylons={},fuel=900,flare=0,chaff=0,gun=0}}}}) return net.lua2json({})`);
  await nap(5000);
  console.log(name, await d.mission(HER + 'local w=Unit.getByName("SHOW-probe-1") if not w then return net.lua2json({gone=true}) end local f,r=F(w:getPoint()) return net.lua2json({f=f,r=r})'));
}
await gone();
process.exit(0);
