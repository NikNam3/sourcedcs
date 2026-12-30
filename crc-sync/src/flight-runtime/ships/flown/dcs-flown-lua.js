'use strict';

// The Lua an aircraft of crc-sync's own is flown with from a ship in DCS: the recovery tanker (docs/adr/0225) and the rescue helicopter (docs/adr/0230). Pure text; who
// sends it is orders.js. `what` names the kind in the first line, for the log.
//   spawnLua   on a parking spot of the ship, on her side: one that lands on her must be of it. An aircraft appears only on a ship of the mission file: on others DCS
//              takes the spot and shows nothing. Which spot is DCS's choice
//   startLua   engines on, for one made with them off
//   routeLua   a new way; it begins where DCS has the aircraft, `points[0]` gives only the speed and height there
//   homeLua    back to the ship; it also answers DCS's object ids: `id`, `shipId`
//   fuelLua    what they have, kilograms
// Each answers `{ ok }`, `{ ok = false, why }` or, for the fuel, `{ ok, fuel = { [group] = kg } }`. Speeds are true airspeed in m/s, heights metres. `tasks` is Lua: the
// tasks of the first point. All it knows of an aircraft is its group's name: found so again after a restart, and never made twice.

const { number, text } = require('../../../traffic/dcs-lua.js');

const COMMON = `
local function no(why) return net.lua2json({ok=false,why=why}) end
local function find(name) local g=Group.getByName(name) if g and g:isExist() and g:getUnit(1) then return g end end
local function wp(x,y,alt,v,tasks,kind,action,ship) return {x=x,y=y,alt=alt,alt_type="BARO",type=kind or "Turning Point",action=action or "Turning Point",speed=v,speed_locked=true,ETA=0,ETA_locked=kind~=nil and kind~="Land",linkUnit=ship,helipadId=ship,task={id="ComboTask",params={tasks=tasks or {}}}} end
local function calm(g) local c=g:getController() c:setOption(0,4) c:setOption(1,0) c:setOption(6,false) return c end
`;

const spoken = (callsign) => ({ name: `${callsign[0]}${callsign.slice(1, -2).toLowerCase()}${callsign.slice(-2)}`, flight: callsign.at(-2), number: callsign.at(-1) });

/**
 * @param {{ what, name, ship, type, side, callsign, mhz }} d `ship` her DCS unit name
 * @param {object} d.how `category` of Group.Category, `task` DCS's name of its duty, `isHot` with its engines running, `check` Lua that may still say no(why): `s` is the ship, `deck` her Airbase,
 *   `legs` two places [radians from her bow, metres] it passes after take-off, `altM`, `ms`
 */
function spawnLua({ what, name, ship, type, side, callsign, mhz, tasks = 'nil', how: { category, task, isHot, check = '', legs: [[turn1, m1], [turn2, m2]], altM, ms } }) {
  const its = spoken(callsign);
  return `-- ${what} spawn ${name}${COMMON}local name=${text(name)} if find(name) then return net.lua2json({ok=true,there=true}) end
local s=Unit.getByName(${text(ship)}) local deck=Airbase.getByName(${text(ship)}) if not s or not deck then return no("NO_SHIP") end
${check}local d=Unit.getDescByName(${text(type)}) if not d or not d.fuelMassMax then return no("NO_TYPE") end
local p,q=s:getPoint(),s:getPosition() local h=math.atan2(q.x.z,q.x.x) local id=tonumber(s:getID())
local function at(turn,m) return p.x+math.cos(h+turn)*m,p.z+math.sin(h+turn)*m end local x1,z1=at(${turn1},${m1}) local x2,z2=at(${turn2},${m2})
local done,g=pcall(coalition.addGroup,s:getCountry(),Group.Category.${category},{name=name,task=${text(task)},tasks={},uncontrolled=${!isHot},start_time=0,x=p.x,y=p.z,communication=true,frequency=${number(mhz, 3)},modulation=0,
 route={points={wp(p.x,p.z,18,70,${tasks},${isHot ? '"TakeOffParkingHot","From Parking Area Hot"' : '"TakeOffParking","From Parking Area"'},id),wp(x1,z1,${altM},${ms}),wp(x2,z2,${altM},${ms}),wp(p.x,p.z,0,70,nil,"Land","Landing",id)}},
 units={{name=${text(`${name}-1`)},type=${text(type)},skill="Excellent",x=p.x,y=p.z,alt=18,alt_type="BARO",speed=0,heading=h,psi=-h,payload={pylons={},fuel=d.fuelMassMax,flare=30,chaff=30,gun=100},
 callsign={[1]=1,[2]=${its.flight},[3]=${its.number},name=${text(its.name)}},onboard_num=${text(side)}}}})
if not done or not g then return no(tostring(g)) end return net.lua2json({ok=true})`;
}

/** @param {{ what, name, ship? }} d with the ship's unit name it also answers DCS's object ids: `id`, `shipId` */
const startLua = ({ what, name, ship = null }) => `-- ${what} start ${name}${COMMON}local g=find(${text(name)}) if not g then return no("NOT_THERE") end
calm(g):setCommand({id="Start",params={}}) ${ship === null ? '' : `local her=Unit.getByName(${text(ship)}) `}return net.lua2json({ok=true${ship === null ? '' : ',id=g:getUnit(1).id_,shipId=her and her.id_'}})`;

/** @param {{ what, name, points: { lat, lon, altM, ms }[], tasks?, more? }} d `more` is Lua, run after it with the group `g` and its controller `c` */
function routeLua({ what, name, points, tasks = 'nil', more = '' }) {
  const [first, ...rest] = points;
  return `-- ${what} route ${name}${COMMON}local g=find(${text(name)}) if not g then return no("NOT_THERE") end
local p=g:getUnit(1):getPoint() local way={wp(p.x,p.z,${number(first.altM, 0)},${number(first.ms, 1)},${tasks})}
for _,q in ipairs({${rest.map(({ lat, lon, altM, ms }) => `{${number(lat, 6)},${number(lon, 6)},${number(altM, 0)},${number(ms, 1)}}`).join(',')}}) do local m=coord.LLtoLO(q[1],q[2]) way[#way+1]=wp(m.x,m.z,q[3],q[4]) end
local c=calm(g) c:setTask({id="Mission",params={airborne=true,route={points=way}}})
${more}return net.lua2json({ok=true})`;
}

/** One with more than `fuelKg` is made again in the air, the same but for its fuel: DCS lets none dump it. */
const lightLua = ({ name, light: { fuelKg, task, side, callsign, mhz } }) => {
  const its = spoken(callsign);
  return `local u=g:getUnit(1) local max=u:getDesc().fuelMassMax or 0 if u:inAir() and u:getFuel()*max>${number(fuelKg, 0)} then local a,v=u:getPosition(),u:getVelocity() local h=math.atan2(a.x.z,a.x.x)
local done,n=pcall(coalition.addGroup,u:getCountry(),Group.Category.AIRPLANE,{name=${text(name)},task=${text(task)},x=a.p.x,y=a.p.z,communication=true,frequency=${number(mhz, 3)},modulation=0,route={points=way},
 units={{name=${text(`${name}-1`)},type=u:getTypeName(),skill="Excellent",x=a.p.x,y=a.p.z,alt=a.p.y,alt_type="BARO",speed=math.sqrt(v.x^2+v.y^2+v.z^2),heading=h,psi=-h,payload={pylons={},fuel=${number(fuelKg, 0)},flare=30,chaff=30,gun=100},
 callsign={[1]=1,[2]=${its.flight},[3]=${its.number},name=${text(its.name)}},onboard_num=${text(side)}}}})
if not done or not n then return no(tostring(n)) end calm(n) return net.lua2json({ok=true,light=true,id=n:getUnit(1).id_,shipId=s.id_}) end
`;
};

/** @param {{ what, name, ship, ms, landMs, light? }} d `ms` on the way there, `landMs` at the end; `light` { fuelKg, task, side, callsign, mhz }: with no more fuel than that */
const homeLua = ({ what, name, ship, ms, landMs, light = null }) => `-- ${what} home ${name}${COMMON}local g=find(${text(name)}) local s=Unit.getByName(${text(ship)}) if not g or not s then return no("NOT_THERE") end
local p,q,id=g:getUnit(1):getPoint(),s:getPoint(),tonumber(s:getID()) local way={wp(p.x,p.z,p.y,${ms}),wp(q.x,q.z,0,${landMs},nil,"Land","Landing",id)}
${light ? lightLua({ name, light }) : ''}calm(g):setTask({id="Mission",params={airborne=true,route={points=way}}}) return net.lua2json({ok=true,id=g:getUnit(1).id_,shipId=s.id_})`;

const fuelLua = ({ what, names }) => `-- ${what} fuel ${names.join(' ')}${COMMON}local fuel={}
for _,name in ipairs({${names.map(text).join(',')}}) do local g=find(name) if g then local u=g:getUnit(1) fuel[name]=u:getFuel()*u:getDesc().fuelMassMax end end return net.lua2json({ok=true,fuel=fuel})`;

module.exports = { COMMON, spawnLua, startLua, routeLua, homeLua, fuelLua };
