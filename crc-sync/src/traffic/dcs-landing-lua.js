'use strict';

// The two orders of a landing in DCS (docs/adr/0217), beside dcs-lua.js's. Pure text. Flown at Incirlik on 2026-12-24 and -25:
//   landLua    DCS's own landing, straight in (option 36 at 0; else it may fly an overhead pattern). DCS lands an aircraft only on a
//              field of its own side: the Lua looks again, and says no
//   breakLua   the way back. A landing aircraft ignores a new way, but not a landing elsewhere: it is sent to another field of its
//              side, and BREAK_S later given our way. Whoever sends this sends the way again a few times (phase.js)

const { MS_PER_KT } = require('../units');
const { COMMON, FIELD, number, place, point, text } = require('./dcs-lua.js');

const BREAK_S = 2;
const LAND_FIRST_M = 1500; // the first point of a landing lies ahead: DCS turns back to one it has passed

const LANDING = `
local function land(g,base,kt) local u=g:getUnit(1) local p,v,r=u:getPoint(),u:getVelocity(),base:getRunways()[1] local n=math.max(1,math.sqrt(v.x^2+v.z^2))
 local function wp(x,z,alt,more) local w={x=x,y=z,alt=alt,alt_type="BARO",speed=kt,speed_locked=true,ETA=0,ETA_locked=false,type="Turning Point",action="Turning Point",task={id="ComboTask",params={tasks={}}}}
  for k,x in pairs(more or {}) do w[k]=x end return w end
 g:getController():setTask({id="Mission",params={airborne=true,route={points={wp(p.x+v.x/n*${LAND_FIRST_M},p.z+v.z/n*${LAND_FIRST_M},p.y),
  wp(r.position.x,r.position.z,r.position.y,{type="Land",action="Landing",airdromeId=base:getID()})}}}}) end
`;

const speed = (kt) => number(kt * MS_PER_KT, 1);

/** @param {{ name: string, runwayAt: { lat, lon }, kt: number }} d `runwayAt` a threshold of the field, `kt` true airspeed */
function landLua({ name, runwayAt, kt }) {
  return `-- traffic land ${name}${COMMON}${FIELD}${LANDING}local g=find(${text(name)}) if not g then return net.lua2json({ok=false,why="not there"}) end
local base=fieldAt(${place(runwayAt)}) if not base or base:getCoalition()~=g:getCoalition() then return net.lua2json({ok=false,why="not a field of its side"}) end
calm(g):setOption(36,0) land(g,base,${speed(kt)}) return net.lua2json({ok=true})`;
}

/** @param {{ name: string, runwayAt: { lat, lon }, kt: number, points: { lat, lon, altM, kt }[] }} d `runwayAt` where it was landing */
function breakLua({ name, runwayAt, kt, points }) {
  return `-- traffic break ${name}${COMMON}${FIELD}${LANDING}local g=find(${text(name)}) if not g then return net.lua2json({ok=false,why="not there"}) end
local here,best,far=fieldAt(${place(runwayAt)}),nil,nil local p=g:getUnit(1):getPoint()
for _,a in ipairs(world.getAirbases()) do if a:getDesc().category==Airbase.Category.AIRDROME and a:getCoalition()==g:getCoalition() and not (here and a:getID()==here:getID()) and #a:getRunways()>0 then
 local q=a:getPoint() local d=(q.x-p.x)^2+(q.z-p.z)^2 if not far or d<far then best,far=a,d end end end
if best then land(g,best,${speed(kt)}) end
timer.scheduleFunction(function() local g=find(${text(name)}) if g then g:getController():setTask({id="Mission",params={airborne=true,route={points=wps({${points.map(point).join(',')}})}}}) end end,nil,timer.getTime()+${BREAK_S})
return net.lua2json({ok=true})`;
}

module.exports = { landLua, breakLua };
