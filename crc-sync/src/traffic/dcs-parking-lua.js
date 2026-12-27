'use strict';

// The orders for an aircraft in its parking place (docs/adr/0221), beside dcs-lua.js's. Pure text. Flown at Incirlik on 2026-12-26:
//   parkLua      a new aircraft, engines off, in the parking place of that Term_Index: `uncontrolled`, so it stands there until it is started
//   startLua     starts the engines, and it taxis when DCS's tower lets it
//   parkingLua   `{ ok, places: [[Term_Index, lat, lon, isFree], ...], statics: [[lat, lon, spanM, isAircraft, name], ...] }` of the field at `runwayAt`: its places
//                (one that is not free, a player's slot too: DCS puts an aircraft asked for there into another, without a word), and the
//                mission's static objects there, which are in no list of units
//   clearLua     takes static objects away, by name; the next mission load has them again
//   objectIdLua  `{ ok, id }`: the number the hook environment knows it by, which is not the unit id DCS-gRPC reports

const STATICS_M = 5000;

const { COMMON, FIELD, number, place, point, text } = require('./dcs-lua.js');

/**
 * @param {{ name, unitName, type, paint, fuelKg, spot: number, runwayAt: { lat, lon }, points: { lat, lon, altM, kt }[] }} d `spot` a Term_Index of
 *   the field at `runwayAt`, `points` where it flies after takeoff
 */
function parkLua({ name, unitName, type, paint, fuelKg, spot, runwayAt, points }) {
  return `-- traffic park ${name}${COMMON}${FIELD}local name=${text(name)} if find(name) then return net.lua2json({ok=true,there=true}) end
local base=fieldAt(${place(runwayAt)}) if not base then return net.lua2json({ok=false,why="no field there"}) end
local land=countryOf(base:getCoalition()) if not land then return net.lua2json({ok=false,why="no country on the field's side"}) end
local at for _,p in ipairs(base:getParking()) do if p.Term_Index==${number(spot, 0)} then at=p.vTerminalPos end end if not at then return net.lua2json({ok=false,why="no such parking place"}) end
local way=wps({${points.map(point).join(',')}})
table.insert(way,1,{x=at.x,y=at.z,alt=at.y,alt_type="BARO",speed=70,speed_locked=true,ETA=0,ETA_locked=false,type="TakeOffParking",action="From Parking Area",airdromeId=base:getID(),task={id="ComboTask",params={tasks={}}}})
local done,g=pcall(coalition.addGroup,land,Group.Category.AIRPLANE,{name=name,task="Transport",uncontrolled=true,hidden=false,x=at.x,y=at.z,route={points=way},
 units={{name=${text(unitName)},type=${text(type)},skill="High",livery_id=${text(paint)},x=at.x,y=at.z,alt=at.y,alt_type="BARO",speed=0,heading=0,psi=0,parking=${number(spot, 0)},
 payload={pylons={},fuel=${number(fuelKg, 0)},flare=0,chaff=0,gun=0},onboard_num="001"}}})
if not done or not g then return net.lua2json({ok=false,why=tostring(g)}) end
calm(g) return net.lua2json({ok=true})`;
}

function startLua({ name }) {
  return `-- traffic start ${name}${COMMON}local g=find(${text(name)}) if not g then return net.lua2json({ok=false,why="not there"}) end
g:getController():setCommand({id="Start",params={}}) return net.lua2json({ok=true})`;
}

function parkingLua({ runwayAt }) {
  return `-- traffic places here${COMMON}${FIELD}local base=fieldAt(${place(runwayAt)}) if not base then return net.lua2json({ok=false,why="no field there"}) end
local free={} for _,p in ipairs(base:getParking(true)) do free[p.Term_Index]=true end
local out={} for _,p in ipairs(base:getParking()) do local lat,lon=coord.LOtoLL(p.vTerminalPos) out[#out+1]={p.Term_Index,lat,lon,free[p.Term_Index]==true} end
local statics,c={},base:getPoint() for side=0,2 do for _,s in ipairs(coalition.getStaticObjects(side)) do pcall(function() local q=s:getPoint() if (q.x-c.x)^2+(q.z-c.z)^2<${STATICS_M}^2 then
 local d=s:getDesc() local lat,lon=coord.LOtoLL(q) local b,a=d.box,d.attributes statics[#statics+1]={lat,lon,b and math.max(b.max.x-b.min.x,b.max.z-b.min.z) or 0,a~=nil and a.Air==true,s:getName()} end end) end end
return net.lua2json({ok=true,places=out,statics=statics})`;
}

function clearLua({ names }) {
  return `-- traffic clear ${names.length}${COMMON}for _,n in ipairs({${names.map(text).join(',')}}) do local o=StaticObject.getByName(n) if o and o:isExist() then o:destroy() end end return net.lua2json({ok=true})`;
}

function objectIdLua({ name }) {
  return `-- traffic id ${name}${COMMON}local g=find(${text(name)}) if not g then return net.lua2json({ok=false,why="not there"}) end
return net.lua2json({ok=true,id=g:getUnit(1).id_})`;
}

module.exports = { parkLua, startLua, parkingLua, clearLua, objectIdLua };
