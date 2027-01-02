// node landprobe.mjs: two other ways to bring an SH-60 onto the stopped ship. C (300 m right of her line): Land waypoint at deck height. D (300 m left): the "Land" task at a deck point. 3 min, then removed.
import { connect } from './dcs.mjs';
import { nap } from './stage.mjs';
const d = connect(), parse = x => { while (typeof x === 'string') x = JSON.parse(x); return x; };
const HER = `local u for _,g in ipairs(coalition.getGroups(2)) do for _,x in ipairs(g:getUnits()) do if x:getTypeName()=="CVN_72" then u=u or x end end end local p=u:getPosition() local function P(f,r) return p.p.x+p.x.x*f+p.z.x*r,p.p.z+p.x.z*f+p.z.z*r end `;
const gone = n => d.mission(`local g=Group.getByName("${n}") if g then g:destroy() end return net.lua2json({})`);
const make = (n, r) => d.mission(HER + `local h=math.atan2(p.x.z,p.x.x) local x,z=P(-1200,${r}) local x2,z2=P(2500,${r})
coalition.addGroup(u:getCountry(),Group.Category.HELICOPTER,{name="${n}",task="Transport",route={points={{x=x,y=z,alt=100,alt_type="BARO",type="Turning Point",action="Turning Point",speed=25},{x=x2,y=z2,alt=100,alt_type="BARO",type="Turning Point",action="Turning Point",speed=25}}},
units={{name="${n}-1",type="SH-60B",skill="High",x=x,y=z,alt=100,alt_type="BARO",speed=25,heading=h,payload={pylons={},fuel=900,flare=0,chaff=0,gun=0}}}}) return net.lua2json({})`);
const look = n => d.mission(HER + `local w=Unit.getByName("${n}-1") if not w then return net.lua2json({gone=true}) end local a=w:getPoint() local dx,dz=a.x-p.p.x,a.z-p.p.z return net.lua2json({f=math.floor(dx*p.x.x+dz*p.x.z),r=math.floor(dx*p.z.x+dz*p.z.z),alt=math.floor(a.y),air=w:inAir(),x=a.x,y=a.y,z=a.z})`);
try {
  await gone('SHOW-c'); await gone('SHOW-d'); await nap(1500);
  await make('SHOW-c', 300); await make('SHOW-d', -300); await nap(3000);
  console.log('C', await d.mission(HER + `local g=Group.getByName("SHOW-c") local a=g:getUnit(1):getPoint() local id=tonumber(u:getID()) local x,z=P(-40,0)
g:getController():setTask({id="Mission",params={airborne=true,route={points={{x=a.x,y=a.z,alt=a.y,alt_type="BARO",type="Turning Point",action="Turning Point",speed=25},{x=x,y=z,alt=20,alt_type="BARO",type="Land",action="Landing",speed=15,linkUnit=id,helipadId=id}}}}}) return net.lua2json({ok=true})`));
  console.log('D', await d.mission(HER + `local g=Group.getByName("SHOW-d") local x,z=P(-95,32) g:getController():setTask({id="Land",params={point={x=x,y=z},durationFlag=true,duration=600}}) return net.lua2json({ok=true})`));
  await d.mission('trigger.action.outText("Two helicopters behind the ship: RIGHT one = land order at deck height, LEFT one = land at this point.",30) return net.lua2json({})');
  for (let i = 0; i < 36; i++) {
    await nap(5000);
    const out = [];
    for (const n of ['SHOW-c', 'SHOW-d']) { const h = parse(await look(n)); out.push(n.slice(-1), h.gone ? 'gone' : `f${h.f} r${h.r} alt${h.alt} ${h.air ? 'AIR' : 'DOWN'}`); if (!h.gone && i % 3 === 0) await d.mission(`trigger.action.illuminationBomb({x=${h.x},y=${h.y + 200},z=${h.z}},700000) return net.lua2json({})`); }
    console.log((i + 1) * 5, 's', out.join(' '));
    if (out[1] === 'gone' && out[3] === 'gone') break;
  }
} finally { await gone('SHOW-c'); await gone('SHOW-d'); }
process.exit(0);
