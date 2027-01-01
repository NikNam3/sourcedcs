// read only: aircraft (units and statics) on or by the ship, and the players' slots in the loaded mission
import { connect } from './dcs.mjs';
import { openStage } from './stage.mjs';
const d = connect();
const s = await openStage(d, { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
console.log(await s.mission(`local o={} local yaw=math.atan2(p.x.z,p.x.x)
local function add(kind,n,t,pt) local dx,dz=pt.x-p.p.x,pt.z-p.p.z local f=dx*math.cos(yaw)+dz*math.sin(yaw) local r=-dx*math.sin(yaw)+dz*math.cos(yaw)
 if math.abs(f)<200 and math.abs(r)<60 and pt.y-p.p.y>12 then o[#o+1]=string.format("%s %s | %s | f %.0f r %.0f",kind,n,t,f,r) end end
for side=0,2 do for _,g in ipairs(coalition.getGroups(side)) do if g:getCategory()<=1 then for _,w in ipairs(g:getUnits()) do add("unit",w:getName(),w:getTypeName(),w:getPoint()) end end end
 for _,w in ipairs(coalition.getStaticObjects(side)) do local t=w:getTypeName() if t:find("F%-") or t:find("FA%-") or t:find("E%-2") or t:find("S%-3") or t:find("H%-60") or t:find("_Hornet") or t:find("F%-14") then add("static",w:getName(),t,w:getPoint()) end end end
return net.lua2json(o)`));
console.log(await d.hook(`local o={} for _,side in ipairs({'blue','red'}) do for _,sl in ipairs(DCS.getAvailableSlots(side) or {}) do if tostring(sl.groupName):find("72") or tostring(sl.onboard_num) then o[#o+1]=tostring(sl.unitId)..' '..tostring(sl.groupName)..' '..tostring(sl.type) end end end return table.concat(o,'; ',1,math.min(#o,40))`));
process.exit(0);
