// J08: what an AI helicopter needs to land on the ship BY ITSELF. Only orders and reading (status of the ship's tower, DCS events); nothing is written into DCS.
// node landwatch.mjs [nmAstern] [altM] [kt] [type] [clear]   LIGHTS=2: the ship's recovery lights on for the whole run (DCS's own mission order; -1 auto, 1 launch), launch lights again at the end
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
import flown from '/home/nklx/dev/personal/sourcedcs-crew/crc-sync/src/flight-runtime/ships/flown/dcs-flown-lua.js';
const [nm = 5, alt = 150, kt = 80] = process.argv.slice(2, 5).map(Number), type = process.argv[5] ?? 'SH-60B', isHeli = type === 'SH-60B';
const d = connect(), s = await openStage(d, { at: [0, -2] });
const parse = x => { while (typeof x === 'string') x = JSON.parse(x); return x; };
const second = process.env.SECOND === '1'; // a second, empty carrier under way, 8 km off ours
let HER = 'local u for _,g in ipairs(coalition.getGroups(2)) do for _,x in ipairs(g:getUnits()) do if x:getTypeName()=="CVN_72" then u=u or x end end end local p=u:getPosition() local function P(f,r) return p.p.x+p.x.x*f+p.z.x*r,p.p.z+p.x.z*f+p.z.z*r end ';
console.log(await s.hook('S.sg=S.sg or package.loadlib(lfs.writedir()..[[Scripts\\SourceGround\\source_ground.dll]],"luaopen_source_ground")() return "open "..tostring(S.sg.open())'));
await d.mission('local g=Group.getByName("SHOW-w") if g then g:destroy() end return net.lua2json({})'); await nap(2000);
if (second) {
  console.log(await d.mission(HER + `local old=Group.getByName("SHOW-cv") if old then old:destroy() end local x,z=P(0,9000) local w=atmosphere.getWind({x=x,y=25,z=z}) local h=math.atan2(-w.z,-w.x)
coalition.addGroup(u:getCountry(),Group.Category.SHIP,{name="SHOW-cv",units={{name="SHOW-cv-1",type="CVN_73",x=x,y=z,heading=h,skill="Excellent"}},route={points={{x=x,y=z,speed=6,type="Turning Point",action="Turning Point"},{x=x+math.cos(h)*20000,y=z+math.sin(h)*20000,speed=6,type="Turning Point",action="Turning Point"}}}})
return net.lua2json({carrier=true,heading=math.floor(math.deg(h))})`));
  HER = HER.replace('x:getTypeName()=="CVN_72" then u=u or x', 'x:getName()=="SHOW-cv-1" then u=x');
  await nap(60000);
}
const made = parse(await d.mission(HER + flown.COMMON + `
SHOW_EV={} if SHOW_H then world.removeEventHandler(SHOW_H) end
local names={} for k,v in pairs(world.event) do names[v]=k end
SHOW_H={onEvent=function(_,e) local w=e.initiator if not w or not w.getName then return end local ok,n=pcall(w.getName,w) if ok and n=="SHOW-w-1" then local pl="" if e.place and e.place.getName then pl=" at "..e.place:getName() end SHOW_EV[#SHOW_EV+1]=string.format("%.0f %s%s",timer.getTime(),tostring(names[e.id] or e.id),pl) end end}
world.addEventHandler(SHOW_H)
local id=tonumber(u:getID()) local x,z=P(${-nm * 1852},400) local h=math.atan2(p.x.z,p.x.x) local q=u:getPoint()
coalition.addGroup(u:getCountry(),Group.Category.${isHeli ? "HELICOPTER" : "AIRPLANE"},{name="SHOW-w",task="${isHeli ? "Transport" : "Refueling"}",communication=true,frequency=127.5,modulation=0,route={points={wp(x,z,${alt},${kt * 0.514},nil,nil,nil),wp(q.x,q.z,0,25,nil,"Land","Landing",id)}},
units={{name="SHOW-w-1",type="${type}",skill="Excellent",x=x,y=z,alt=${alt},alt_type="BARO",speed=${kt * 0.514},heading=h,psi=-h,payload={pylons={},fuel=${isHeli ? 900 : 2000},flare=0,chaff=0,gun=0}}}})
return net.lua2json({ship=u.id_,shipUnit=id,name=u:getName()})`));
console.log('made', made);
await s.note(`${type} ${nm} miles astern, ordered to land on the ship by itself. Only watching.`, 30);
await nap(4000);
const lit = process.env.LIGHTS === undefined ? null : Number(process.env.LIGHTS);
if (lit !== null) console.log('lights', lit, await s.lights(lit));
let last = '', seen = 0, still = 0, isCleared = false;
const clear = process.argv[6] === 'clear'; // the one write: the ship's status 20, what a jet had on its final
for (let i = 0; i < (isHeli && lit === null ? 130 : 260); i++) {
  const h = parse(await d.mission(HER + `local w=Unit.getByName("SHOW-w-1") if not w then return net.lua2json({gone=true,ev=SHOW_EV}) end local a=w:getPoint() local v=w:getVelocity() local sv=u:getVelocity() local dx,dz=a.x-p.p.x,a.z-p.p.z return net.lua2json({id=w.id_,t=math.floor(timer.getTime()),f=math.floor(dx*p.x.x+dz*p.x.z),r=math.floor(dx*p.z.x+dz*p.z.z),y=math.floor(a.y*10)/10,ms=math.floor(math.sqrt((v.x-sv.x)^2+(v.z-sv.z)^2)),vy=math.floor(v.y*10)/10,air=w:inAir(),ev=SHOW_EV})`));
  for (const e of (h.ev ? Object.values(h.ev) : []).slice(seen)) { console.log('EVENT', e); seen++; }
  if (h.gone) { console.log('gone'); break; }
  const tower = String(await s.hook(`local g=S.sg local function x(...) local ok,v=pcall(...) if ok then return tostring(v) end return "err" end return "tower "..x(g.status,${h.id}).." mayLand "..x(g.mayLand,${h.id}).." deck "..x(g.deckStatus,${made.ship},${h.id})`));
  // DCS's own recovery Case (1 to 3) and whether the ship's marshal list holds the helicopter: read only, by showtrial.dll, which stage.lua has loaded
  const marshal = String(await s.hook(`local ok,v=pcall(S.d.ship,${made.ship}) v=ok and tostring(v) or "" local c=tonumber(v:match("^case (%-?%d+)")) return "Case "..tostring(c and c+1).." marshal "..tostring(v:match("marshal (%d+)")).." inList "..tostring(v:find(" key ${h.id}:",1,true)~=nil)`));
  if (clear && !isCleared && h.f > -3300 && h.ms < 34 && tower.endsWith('deck 18')) { isCleared = true; console.log('SET 20:', await s.hook(`return tostring(S.sg.setDeckStatus(${made.ship},${h.id},20))`), 'at f', h.f); }
  const line = `${h.t} f ${h.f} r ${h.r} y ${h.y} ${h.ms}m/s vy ${h.vy} ${h.air ? 'AIR' : 'DOWN'} | ${tower} | ${marshal}`;
  if (tower !== last || i % 2 === 0) console.log(line);
  last = tower;
  still = !h.air ? still + 1 : 0;
  if (still >= 12) { console.log('down and stayed'); break; }
  await nap((clear && !isCleared && h.f > -4200) || (lit !== null && h.f > -3500 && h.f < -2600) ? 300 : 5000); // close to the slow point: look often, DCS's own moment is a few seconds long
}
await d.mission('if SHOW_H then world.removeEventHandler(SHOW_H) SHOW_H=nil end local g=Group.getByName("SHOW-w") if g then g:destroy() end local c=Group.getByName("SHOW-cv") if c then c:destroy() end return net.lua2json({})');
if (lit !== null) await s.lights(Number(process.env.SHOW_LIGHTS ?? 1));
process.exit(0);
