// J08 comparison: the same AI SH-60B, the same kind of "Land" point, but at an airfield. Only orders and reading.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
import flown from '/home/nklx/dev/personal/sourcedcs-crew/crc-sync/src/flight-runtime/ships/flown/dcs-flown-lua.js';
const d = connect(), s = await openStage(d, { at: [0, -2] });
const parse = x => { while (typeof x === 'string') x = JSON.parse(x); return x; };
console.log(await s.hook('S.sg=S.sg or package.loadlib(lfs.writedir()..[[Scripts\\SourceGround\\source_ground.dll]],"luaopen_source_ground")() return "open "..tostring(S.sg.open())'));
const off = () => d.mission('if SHOW_H then world.removeEventHandler(SHOW_H) SHOW_H=nil end local g=Group.getByName("SHOW-w") if g then g:destroy() end return net.lua2json({})');
await off(); await nap(2000);
const made = parse(await d.mission(flown.COMMON + `
local u for _,g in ipairs(coalition.getGroups(2)) do for _,x in ipairs(g:getUnits()) do if x:getTypeName()=="CVN_72" then u=u or x end end end
local p=u:getPoint() local best,far
for _,side in ipairs({2,0}) do for _,b in ipairs(coalition.getAirbases(side)) do if b:getDesc().category==Airbase.Category.AIRDROME then local a=b:getPoint() local m=math.sqrt((a.x-p.x)^2+(a.z-p.z)^2) if not far or m<far then best,far=b,m end end end end
local a=best:getPoint() local bx,bz=a.x,a.z local dx,dz=p.x-bx,p.z-bz local m=math.sqrt(dx*dx+dz*dz) local x,z=bx+dx/m*9260,bz+dz/m*9260 local alt=math.max(a.y,land.getHeight({x=x,y=z}))+150 local h=math.atan2(bz-z,bx-x)
SHOW_EV={} local names={} for k,v in pairs(world.event) do names[v]=k end
SHOW_H={onEvent=function(_,e) local w=e.initiator if not w or not w.getName then return end local ok,n=pcall(w.getName,w) if ok and n=="SHOW-w-1" then local pl="" if e.place and e.place.getName then pl=" at "..e.place:getName() end SHOW_EV[#SHOW_EV+1]=string.format("%.0f %s%s",timer.getTime(),tostring(names[e.id] or e.id),pl) end end}
world.addEventHandler(SHOW_H)
local last=wp(bx,bz,a.y,25,nil,"Land","Landing") last.airdromeId=best:getID()
coalition.addGroup(u:getCountry(),Group.Category.HELICOPTER,{name="SHOW-w",task="Transport",communication=true,frequency=127.5,modulation=0,route={points={wp(x,z,alt,41,nil,nil,nil),last}},
units={{name="SHOW-w-1",type="SH-60B",skill="Excellent",x=x,y=z,alt=alt,alt_type="BARO",speed=41,heading=h,psi=-h,payload={pylons={},fuel=900,flare=0,chaff=0,gun=0}}}})
return net.lua2json({field=best:getName(),side=best:getCoalition(),kmFromShip=math.floor(far/1000),x=bx,z=bz,elev=math.floor(a.y)})`));
console.log('made', made);
let seen = 0, still = 0;
for (let i = 0; i < 130; i++) {
  await nap(5000);
  const h = parse(await d.mission(`local w=Unit.getByName("SHOW-w-1") if not w then return net.lua2json({gone=true,ev=SHOW_EV}) end local a=w:getPoint() local v=w:getVelocity() return net.lua2json({id=w.id_,t=math.floor(timer.getTime()),m=math.floor(math.sqrt((a.x-(${made.x}))^2+(a.z-(${made.z}))^2)),agl=math.floor((a.y-land.getHeight({x=a.x,y=a.z}))*10)/10,ms=math.floor(math.sqrt(v.x^2+v.z^2)),air=w:inAir(),ev=SHOW_EV})`));
  for (const e of (h.ev ? Object.values(h.ev) : []).slice(seen)) { console.log('EVENT', e); seen++; }
  if (h.gone) { console.log('gone'); break; }
  const tower = String(await s.hook(`local g=S.sg local function x(...) local ok,v=pcall(...) if ok then return tostring(v) end return "err" end return "tower "..x(g.status,${h.id}).." mayLand "..x(g.mayLand,${h.id})`));
  console.log(`${h.t} from field ${h.m} m, height ${h.agl}, ${h.ms} m/s ${h.air ? 'AIR' : 'DOWN'} | ${tower}`);
  still = !h.air ? still + 1 : 0;
  if (still >= 12) { console.log('down and stayed'); break; }
}
await off();
process.exit(0);
