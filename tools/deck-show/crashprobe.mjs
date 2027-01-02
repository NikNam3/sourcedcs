// node crashprobe.mjs: two SH-60s astern, A only flying, B given crc-sync's land order; which one stays up? 45 s, then removed.
import { createRequire } from 'node:module';
import { connect } from './dcs.mjs';
import { nap } from './stage.mjs';
const require = createRequire('/home/nklx/dev/personal/sourcedcs-crew/crc-sync/src/x.js');
const flown = require('./flight-runtime/ships/flown/dcs-flown-lua.js');
const d = connect(), parse = x => { while (typeof x === 'string') x = JSON.parse(x); return x; };
const HER = `local u for _,g in ipairs(coalition.getGroups(2)) do for _,x in ipairs(g:getUnits()) do if x:getTypeName()=="CVN_72" then u=u or x end end end local p=u:getPosition() `;
const gone = n => d.mission(`local g=Group.getByName("${n}") if g then g:destroy() end return net.lua2json({})`);
const make = (n, r) => d.mission(HER + `local h=math.atan2(p.x.z,p.x.x) local function P(f,r) return p.p.x+p.x.x*f+p.z.x*r,p.p.z+p.x.z*f+p.z.z*r end local x,z=P(-2500,${r}) local x2,z2=P(2500,${r})
coalition.addGroup(u:getCountry(),Group.Category.HELICOPTER,{name="${n}",task="Transport",route={points={{x=x,y=z,alt=150,alt_type="BARO",type="Turning Point",action="Turning Point",speed=35},{x=x2,y=z2,alt=150,alt_type="BARO",type="Turning Point",action="Turning Point",speed=35}}},
units={{name="${n}-1",type="SH-60B",skill="High",x=x,y=z,alt=150,alt_type="BARO",speed=35,heading=h,payload={pylons={},fuel=900,flare=0,chaff=0,gun=0}}}}) return net.lua2json({ship=u:getName()})`);
const look = n => d.mission(HER + `local w=Unit.getByName("${n}-1") if not w then return net.lua2json({gone=true}) end local a=w:getPoint() local dx,dz=a.x-p.p.x,a.z-p.p.z return net.lua2json({f=math.floor(dx*p.x.x+dz*p.x.z),alt=math.floor(a.y)})`);
try {
  await gone('SHOW-air'); await gone('SHOW-a'); await gone('SHOW-b'); await nap(1500);
  const { ship } = parse(await make('SHOW-a', 300));
  await make('SHOW-b', -300);
  await nap(3000);
  console.log('B order', JSON.stringify(await d.mission(flown.homeLua({ what: 'probe', name: 'SHOW-b', ship, ms: 30, landMs: 20 }))));
  for (let i = 0; i < 9; i++) { await nap(5000); console.log(i * 5 + 5, 's A', JSON.stringify(await look('SHOW-a')), 'B', JSON.stringify(await look('SHOW-b'))); }
} finally { await gone('SHOW-a'); await gone('SHOW-b'); }
process.exit(0);
