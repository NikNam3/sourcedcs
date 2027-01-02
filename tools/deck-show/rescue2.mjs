// node rescue.mjs: J08 with crc-sync's own rescue helicopter orders (docs/adr/0230): lower spots shut, made on the plan's rescue spot (8, aft starboard) with its rotor turning; watched, then removed.
import { createRequire } from 'node:module';
import { connect } from './dcs.mjs';
import { nap } from './stage.mjs';
const require = createRequire('/home/nklx/dev/personal/sourcedcs-crew/crc-sync/src/x.js');
const lua = require('./flight-runtime/ships/rescue/dcs-rescue-lua.js');
const plan = require('/home/nklx/dev/personal/sourcedcs-crew/crc-sync/src/flight/ship/deck/plans/nimitz.js');
const d = connect(), name = 'SHOW-rescue';
const P = plan.NIMITZ ?? plan.plan ?? plan, { spots, rescueSpot } = P.helicopters, ours = rescueSpot.BOTH;
const lower = Object.keys(spots).filter(n => Number(n) < ours).map(no => ({ no: Number(no), f: spots[no][0], r: spots[no][1] }));
console.log('spot', ours, spots[ours], 'shut', lower.map(s => s.no).join(','));
const gone = () => d.mission(`local g=Group.getByName("${name}") if g then g:destroy() end return net.lua2json({})`);
const look = () => d.mission(`local s for _,g in ipairs(coalition.getGroups(2)) do for _,x in ipairs(g:getUnits()) do if x:getTypeName()=="CVN_72" then s=s or x end end end local p=s:getPosition() local w=Unit.getByName("${name}-1") if not w then return net.lua2json({gone=true,ship=s:getName()}) end local a=w:getPoint() local dx,dz=a.x-p.p.x,a.z-p.p.z return net.lua2json({ship=s:getName(),f=math.floor(dx*p.x.x+dz*p.x.z),r=math.floor(dx*p.z.x+dz*p.z.z),alt=math.floor(a.y),air=w:inAir(),y=a.y,x=a.x,z=a.z})`);
const { ship } = await look();
try {
  await gone(); await nap(1500);
  await d.mission(`trigger.action.outText("RESCUE HELICOPTER, our system's own: AFT on the STARBOARD side (spot 8). Rotor turning. Does it take off?",40) return net.lua2json({})`);
  console.log("shut", await d.mission(`local s for _,g in ipairs(coalition.getGroups(2)) do for _,x in ipairs(g:getUnits()) do if x:getTypeName()=="CVN_72" then s=s or x end end end local p=s:getPosition() local h=math.atan2(p.x.z,p.x.x) local all={${lower.map(x => `{${x.no},${x.f},${x.r}}`).join(",")}} local n=0 for _,j in ipairs(all) do local name="SHOW-rescue-SHUT"..j[1] local ok=pcall(coalition.addStaticObject,s:getCountry(),{name=name,type="FA-18C_hornet",category="Planes",x=p.p.x+p.x.x*j[2]+p.z.x*j[3],y=p.p.z+p.x.z*j[2]+p.z.z*j[3],heading=h,linkUnit=s:getID(),linkOffset=true,offsets={x=j[2],y=j[3],angle=0}}) if ok then n=n+1 end end timer.scheduleFunction(function() for _,j in ipairs(all) do local o=StaticObject.getByName("SHOW-rescue-SHUT"..j[1]) if o then o:destroy() end end end,nil,timer.getTime()+25) return net.lua2json({placed=n})`));
  await nap(7000);
  console.log('spawn', await d.mission(lua.spawnLua({ name, ship, type: 'SH-60B', side: '612', callsign: 'ANGEL51', mhz: 307.5, shut: { spots: lower.map(s => s.no) } })));
  for (let i = 0; i < 70; i++) {
    const h = await look(); if (h.gone) { console.log('gone'); break; }
    if (i % 5 === 0) { console.log(i * 3, 's', h.f, h.r, 'alt', h.alt, h.air ? 'AIR' : 'deck'); await d.mission(`trigger.action.illuminationBomb({x=${h.x},y=${h.y + 250},z=${h.z}},500000) return net.lua2json({})`); }
    await nap(7000);
  }
} finally { await gone(); await d.mission('trigger.action.outText("Helicopter removed",8) return net.lua2json({})'); }
process.exit(0);
