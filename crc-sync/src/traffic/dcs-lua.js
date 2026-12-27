'use strict';

// The Lua the traffic's aircraft are flown with in DCS (docs/adr/0197): make one, give it a new way, remove some. Pure text; who
// sends it is dcs-aircraft.js. DCS-gRPC's own spawn call has no fields for aeroplanes, so it goes through Eval. Proven in the
// live mission on 2026-12-22:
//   - country 82, the UN peacekeepers, is on the neutral side. The aircraft shoots at nothing, reacts to nothing, is silent on the
//     radio and left alone by AI, but a player can shoot it down (no SetImmortal)
//   - `speed` is true airspeed in m/s, `alt` metres above the sea, a heading grid
//   - places go over as latitude and longitude: DCS's own projection puts them on its map

const { MS_PER_KT } = require('../units');

const RAD = Math.PI / 180;

/** A finite number as Lua text; anything else is a mistake here, never sent. */
function number(value, digits) {
  if (!Number.isFinite(value)) throw new TypeError(`not a number for DCS: ${value}`);
  return value.toFixed(digits);
}

/** Text in quotes. Names and paints are ASCII without control characters (settings.js). */
const text = (value) => `"${String(value).replace(/[\\"]/g, '\\$&')}"`;

const point = ({ lat, lon, altM, kt }) => `{lat=${number(lat, 6)},lon=${number(lon, 6)},alt=${number(altM, 0)},speed=${number(kt * MS_PER_KT, 1)}}`;

const COMMON = `
local function wps(list) local out={} for i,p in ipairs(list) do local m=coord.LLtoLO(p.lat,p.lon)
 out[i]={x=m.x,y=m.z,alt=p.alt,alt_type="BARO",speed=p.speed,speed_locked=true,ETA=0,ETA_locked=false,type="Turning Point",action="Turning Point",task={id="ComboTask",params={tasks={}}}} end return out end
local function find(name) local g=Group.getByName(name) if g and g:isExist() and g:getUnit(1) then return g end end
local function calm(g) local c=g:getController() c:setOption(0,4) c:setOption(1,0) c:setOption(4,0) c:setOption(7,true)
 c:setCommand({id="SetInvisible",params={value=true}}) return c end
`;

/**
 * A new aircraft, unless there is one of that name: `{ ok }`, or `{ ok = false, why }`.
 * @param {{ name, unitName, type, paint, fuelKg, gridHdg, points: { lat, lon, altM, kt }[] }} d `points[0]` is where it starts
 */
function spawnLua({ name, unitName, type, paint, fuelKg, gridHdg, points }) {
  return `-- traffic spawn ${name}${COMMON}local name,h=${text(name)},${number(gridHdg * RAD, 4)}
if find(name) then return net.lua2json({ok=true,there=true}) end
local way=wps({${points.map(point).join(',')}}) local a=way[1]
local done,g=pcall(coalition.addGroup,82,Group.Category.AIRPLANE,{name=name,task="Transport",uncontrolled=false,hidden=false,x=a.x,y=a.y,route={points=way},
 units={{name=${text(unitName)},type=${text(type)},skill="High",livery_id=${text(paint)},x=a.x,y=a.y,alt=a.alt,alt_type="BARO",speed=a.speed,heading=h,psi=-h,
 payload={pylons={},fuel=${number(fuelKg, 0)},flare=0,chaff=0,gun=0},onboard_num="001"}}})
if not done or not g then return net.lua2json({ok=false,why=tostring(g)}) end
calm(g) return net.lua2json({ok=true})`;
}

/** A new way for an aircraft: `{ ok }`, `ok` false when there is none of that name. */
function routeLua({ name, points }) {
  return `-- traffic route ${name}${COMMON}local g=find(${text(name)}) if not g then return net.lua2json({ok=false,why="not there"}) end
calm(g):setTask({id="Mission",params={airborne=true,route={points=wps({${points.map(point).join(',')}})}}}) return net.lua2json({ok=true})`;
}

/** Removes the groups of these names, whether they are there or not: `{ ok }`. */
function removeLua(names) {
  return `-- traffic remove ${names.join(' ')}
for _,name in ipairs({${names.map(text).join(',')}}) do local g=Group.getByName(name) if g then g:destroy() end end return net.lua2json({ok=true})`;
}

module.exports = { number, text, spawnLua, routeLua, removeLua };
