// node landhelo.mjs: brought home as the recovery tanker is (ADR 0225): made in the air astern, crc-sync's own land order (flown homeLua), then its approach begun at once.
import { createRequire } from 'node:module';
import { connect } from './dcs.mjs';
import { nap } from './stage.mjs';
const require = createRequire('/home/nklx/dev/personal/sourcedcs-crew/crc-sync/src/x.js');
const flown = require('./flight-runtime/ships/flown/dcs-flown-lua.js');
const d = connect(), name = 'SHOW-air', parse = x => { while (typeof x === 'string') x = JSON.parse(x); return x; };
const HER = `local u for _,g in ipairs(coalition.getGroups(2)) do for _,x in ipairs(g:getUnits()) do if x:getTypeName()=="CVN_72" then u=u or x end end end local p=u:getPosition() `;
const gone = () => d.mission(`local g=Group.getByName("${name}") if g then g:destroy() end return net.lua2json({})`);
const look = async () => parse(await d.mission(HER + `local w=Unit.getByName("${name}-1") if not w then return net.lua2json({gone=true,ship=u:getName()}) end local a=w:getPoint() local dx,dz=a.x-p.p.x,a.z-p.p.z return net.lua2json({ship=u:getName(),f=math.floor(dx*p.x.x+dz*p.x.z),r=math.floor(dx*p.z.x+dz*p.z.z),alt=math.floor(a.y),air=w:inAir(),x=a.x,y=a.y,z=a.z})`));
const { ship } = await look();
try {
  await gone(); await nap(1500);
  await d.mission(HER + `local x,z=p.p.x+p.x.x*-2500+p.z.x*150,p.p.z+p.x.z*-2500+p.z.z*150 local h=math.atan2(p.x.z,p.x.x)
coalition.addGroup(u:getCountry(),Group.Category.HELICOPTER,{name="${name}",task="Transport",route={points={{x=x,y=z,alt=120,alt_type="BARO",type="Turning Point",action="Turning Point",speed=35},{x=p.p.x,y=p.p.z,alt=120,alt_type="BARO",type="Turning Point",action="Turning Point",speed=35}}},
units={{name="${name}-1",type="SH-60B",skill="Excellent",x=x,y=z,alt=120,alt_type="BARO",speed=35,heading=h,psi=-h,payload={pylons={},fuel=900,flare=0,chaff=0,gun=0}}}}) return net.lua2json({})`);
  await nap(3000);
  const home = parse(await d.mission(flown.homeLua({ what: 'rescue', name, ship, ms: 30, landMs: 20 })));
  console.log('land order', JSON.stringify(home));
  const mission = parse(await d.hook(`return SOURCE_GROUND.call('{"do":"hello"}')`)).mission;
  await nap(1000);
  await d.mission('trigger.action.outText("HELICOPTER 2.5 km BEHIND the ship, ordered to land. Watch astern; red line on F10.",30) return net.lua2json({})');
  let still = 0;
  for (let i = 0; i < 100; i++) {
    const h = await look(); if (h.gone) { console.log('gone'); break; }
    if (i % 5 === 0) { console.log(i * 3, 's', h.f, h.r, 'alt', h.alt, h.air ? 'AIR' : 'deck'); await d.mission(`trigger.action.illuminationBomb({x=${h.x},y=${h.y + 200},z=${h.z}},1000000) return net.lua2json({})`); }
    still = h.air ? 0 : still + 1; if (still > 8) { console.log('landed at', h.f, h.r); await d.mission('trigger.action.outText("Helicopter has LANDED. It stays 30 s.",30) return net.lua2json({})'); await nap(30000); break; }
    await nap(3000);
  }
} finally { await gone(); }
process.exit(0);
