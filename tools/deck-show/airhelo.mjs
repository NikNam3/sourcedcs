// node airhelo.mjs: the rescue helicopter made in the air off the starboard side, one circuit, then ordered to land on the ship; removed at the end.
import { connect } from './dcs.mjs';
import { nap } from './stage.mjs';
const d = connect();
const HER = `local u for _,g in ipairs(coalition.getGroups(2)) do for _,x in ipairs(g:getUnits()) do if x:getTypeName()=="CVN_72" then u=u or x end end end local p=u:getPosition() local id=u:getID()
local function P(f,r) return p.p.x+p.x.x*f+p.z.x*r,p.p.z+p.x.z*f+p.z.z*r end
local function wp(f,r,alt,v,kind,action,on) local x,z=P(f,r) return {x=x,y=z,alt=alt,alt_type="BARO",type=kind or "Turning Point",action=action or "Turning Point",speed=v,speed_locked=true,ETA=0,ETA_locked=false,linkUnit=on,helipadId=on,task={id="ComboTask",params={tasks={}}}} end `;
const note = (t, s) => d.mission(`trigger.action.outText(${JSON.stringify(t)},${s}) return net.lua2json({})`);
const gone = () => d.mission('local g=Group.getByName("SHOW-air") if g then g:destroy() end return net.lua2json({})');
const look = () => d.mission(HER + 'local w=Unit.getByName("SHOW-air-1") if not w then return net.lua2json({gone=true}) end local a=w:getPoint() local dx,dz=a.x-p.p.x,a.z-p.p.z return net.lua2json({f=math.floor(dx*p.x.x+dz*p.x.z),r=math.floor(dx*p.z.x+dz*p.z.z),alt=math.floor(a.y),air=w:inAir()})');
try {
  await gone(); await nap(1500);
  console.log(await d.mission(HER + `local x,z=P(-300,300)
coalition.addGroup(u:getCountry(),Group.Category.HELICOPTER,{name="SHOW-air",task="Transport",route={points={wp(-300,300,60,30),wp(300,250,60,30),wp(500,600,60,30),wp(-300,600,60,30),wp(-300,200,50,20),wp(0,0,20,15,"Land","Landing",id)}},
units={{name="SHOW-air-1",type="SH-60B",skill="High",x=x,y=z,alt=60,alt_type="BARO",speed=30,heading=math.atan2(p.x.z,p.x.x),payload={pylons={},fuel=900,flare=0,chaff=0,gun=0}}}}) return net.lua2json({})`));
  await note('HELICOPTER flying just off the RIGHT side. One circuit, then it comes in to land on the ship. 2-3 minutes.', 40);
  let still = 0;
  for (let i = 0; i < 100; i++) {
    const h = await look(); if (h.gone) { console.log('gone'); break; }
    if (i % 5 === 0) console.log(i * 3, 's', h.f, h.r, 'alt', h.alt, h.air ? 'AIR' : 'deck');
    still = h.air ? 0 : still + 1; if (still > 8) { console.log('landed at', h.f, h.r); await note('Helicopter has landed. It is removed in 20 s.', 20); await nap(20000); break; }
    await nap(3000);
  }
} finally { await gone(); }
process.exit(0);
