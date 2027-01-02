// node helo.mjs: J08, a rescue helicopter of our own: made on the deck with its engines running, flies a circuit off the port side and lands on her; removed once it stands.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
const gone = () => s.mission('local g=Group.getByName("SHOW-helo") if g then g:destroy() end return net.lua2json({})');
const look = () => s.mission('local w=Unit.getByName("SHOW-helo-1") if not w then return net.lua2json({gone=true}) end local a=w:getPoint() local f,r=F(a) local v=w:getVelocity() return net.lua2json({f=f,r=r,alt=a.y,v=math.sqrt(v.x^2+v.z^2),air=w:inAir()})');
try {
  await gone(); await nap(1500);
  await s.mission(`local id=u:getID()
local function at(f,r,alt,v,kind,action,on) local x,z=P(f,r) return {x=x,y=z,alt=alt,alt_type="BARO",type=kind or "Turning Point",action=action or "Turning Point",speed=v,speed_locked=true,ETA=0,ETA_locked=false,linkUnit=on,helipadId=on,formation_template="",task={id="ComboTask",params={tasks={}}}} end
coalition.addGroup(u:getCountry(),Group.Category.HELICOPTER,{name="SHOW-helo",task="Nothing",x=p.p.x,y=p.p.z,route={points={at(0,0,20,30,"TakeOffParkingHot","From Parking Area Hot",id),at(-200,-400,80,40),at(500,-600,80,40),at(-600,-300,60,30),at(0,0,0,20,"Land","Landing",id)}},
units={{name="SHOW-helo-1",type="SH-60B",skill="High",x=p.p.x,y=p.p.z,alt=20,alt_type="BARO",speed=0,heading=math.atan2(p.x.z,p.x.x),payload={pylons={},fuel=900,flare=0,chaff=0,gun=0}}}}) return net.lua2json({})`);
  await nap(3000);
  const first = await look(); console.log('made', JSON.stringify(first));
  if (first.gone) throw new Error('DCS made no helicopter');
  await s.note('HELICOPTER (SH-60) is on deck with rotor turning. It flies off to port, circles and lands again: about 3 minutes.', 30);
  let flew = false, still = 0;
  for (let i = 0; i < 200; i++) {
    const h = await look(); if (h.gone) { console.log('gone'); break; }
    if (i % 10 === 0) console.log(i * 2, 's', h.f.toFixed(0), h.r.toFixed(0), 'alt', h.alt.toFixed(0), 'v', h.v.toFixed(0), h.air ? 'air' : 'deck');
    if (h.air) flew = true;
    still = flew && !h.air ? still + 1 : 0;
    if (still > 15) { console.log('landed at', h.f.toFixed(0), h.r.toFixed(0)); break; }
    await nap(2000);
  }
  console.log(flew ? 'flew' : 'never took off');
} finally { await gone(); await s.note('Helicopter removed', 8); }
process.exit(0);
