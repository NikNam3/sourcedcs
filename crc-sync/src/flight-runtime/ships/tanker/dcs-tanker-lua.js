'use strict';

// The Lua the recovery tanker is flown with in DCS (docs/adr/0225; tried in DCS on 2026-12-26, design §6). Pure text; who sends it is index.js.
//   spawnLua   on a parking spot of the ship, engines off, on her side: a tanker for players and a jet that lands on her are both on it. Without a free
//              spot nothing is made. An aircraft appears only on a ship of the mission file: on others DCS takes the spot and shows nothing
//   startLua   engines on; it taxies to a catapult by itself
//   routeLua   a new way, the tanker's task on its first point. It throws a jet off the hose
//   speedLua   only faster or slower; 15 kt more or less keep a jet on the hose
//   homeLua    back to the ship: DCS flies its own marshal first, up to 38 NM out
//   fuelLua    what they have, kilograms
// Each answers `{ ok }`, `{ ok = false, why }` or, for the fuel, `{ ok, fuel = { [group] = kg } }`. Speeds are true airspeed in m/s, heights metres.

const { number, text } = require('../../../traffic/dcs-lua.js');

const TANKER_TASK = '{{enabled=true,auto=true,id="Tanker",number=1,params={}}}';
const COMMON = `
local function no(why) return net.lua2json({ok=false,why=why}) end
local function find(name) local g=Group.getByName(name) if g and g:isExist() and g:getUnit(1) then return g end end
local function wp(x,y,alt,v,tasks,kind,action,ship) return {x=x,y=y,alt=alt,alt_type="BARO",type=kind or "Turning Point",action=action or "Turning Point",speed=v,speed_locked=true,ETA=0,ETA_locked=kind=="TakeOffParking",linkUnit=ship,helipadId=ship,task={id="ComboTask",params={tasks=tasks or {}}}} end
local function calm(g) local c=g:getController() c:setOption(0,4) c:setOption(1,0) c:setOption(6,false) return c end
`;

/** The frequency of a TACAN channel, Hz: what the ground station answers on. */
function tacanHz({ channel, band }) {
  const isLow = channel < 64;
  const base = band === 'X' ? (isLow ? 962 : 1151) : (isLow ? 1088 : 1025);
  return (base + channel - (isLow ? 1 : 64)) * 1e6;
}
const beacon = (tacan) => (tacan === null ? '' : `c:setCommand({id="ActivateBeacon",params={type=4,system=${tacan.band === 'X' ? 4 : 5},AA=true,bearing=true,callsign=${text(tacan.ident)},channel=${number(tacan.channel, 0)},modeChannel=${text(tacan.band)},frequency=${number(tacanHz(tacan), 0)},unitId=g:getUnit(1):getID()}})\n`);

const spoken = (callsign) => ({ name: `${callsign[0]}${callsign.slice(1, -2).toLowerCase()}${callsign.slice(-2)}`, flight: callsign.at(-2), number: callsign.at(-1) });

/** @param {{ name, ship, type, side, callsign, mhz }} d `ship` her DCS unit name */
function spawnLua({ name, ship, type, side, callsign, mhz }) {
  const its = spoken(callsign);
  return `-- tanker spawn ${name}${COMMON}local name=${text(name)} if find(name) then return net.lua2json({ok=true,there=true}) end
local s=Unit.getByName(${text(ship)}) local deck=Airbase.getByName(${text(ship)}) if not s or not deck then return no("NO_SHIP") end
if #deck:getParking(true)==0 then return no("NO_SPOT") end
local d=Unit.getDescByName(${text(type)}) if not d or not d.fuelMassMax then return no("NO_TYPE") end
local p,q=s:getPoint(),s:getPosition() local h=math.atan2(q.x.z,q.x.x) local id=tonumber(s:getID())
local function at(turn,m) return p.x+math.cos(h+turn)*m,p.z+math.sin(h+turn)*m end local x1,z1=at(0,11000) local x2,z2=at(-2.2,15000)
local done,g=pcall(coalition.addGroup,s:getCountry(),Group.Category.AIRPLANE,{name=name,task="Refueling",tasks={},uncontrolled=true,start_time=0,x=p.x,y=p.z,communication=true,frequency=${number(mhz, 3)},modulation=0,
 route={points={wp(p.x,p.z,18,70,${TANKER_TASK},"TakeOffParking","From Parking Area",id),wp(x1,z1,760,125),wp(x2,z2,760,125),wp(p.x,p.z,0,70,nil,"Land","Landing",id)}},
 units={{name=${text(`${name}-1`)},type=${text(type)},skill="Excellent",x=p.x,y=p.z,alt=18,alt_type="BARO",speed=0,heading=h,psi=-h,payload={pylons={},fuel=d.fuelMassMax,flare=30,chaff=30,gun=100},
 callsign={[1]=1,[2]=${its.flight},[3]=${its.number},name=${text(its.name)}},onboard_num=${text(side)}}}})
if not done or not g then return no(tostring(g)) end return net.lua2json({ok=true})`;
}

const startLua = (name) => `-- tanker start ${name}${COMMON}local g=find(${text(name)}) if not g then return no("NOT_THERE") end
calm(g):setCommand({id="Start",params={}}) return net.lua2json({ok=true})`;

/** @param {{ name, tacan, points: { lat, lon, altM, ms }[] }} d the way begins where DCS has it; `points[0]` gives only the speed and height there */
function routeLua({ name, tacan, points }) {
  const [first, ...rest] = points;
  return `-- tanker route ${name}${COMMON}local g=find(${text(name)}) if not g then return no("NOT_THERE") end
local p=g:getUnit(1):getPoint() local way={wp(p.x,p.z,${number(first.altM, 0)},${number(first.ms, 1)},${TANKER_TASK})}
for _,q in ipairs({${rest.map(({ lat, lon, altM, ms }) => `{${number(lat, 6)},${number(lon, 6)},${number(altM, 0)},${number(ms, 1)}}`).join(',')}}) do local m=coord.LLtoLO(q[1],q[2]) way[#way+1]=wp(m.x,m.z,q[3],q[4]) end
local c=calm(g) c:setTask({id="Mission",params={airborne=true,route={points=way}}})
${beacon(tacan)}return net.lua2json({ok=true})`;
}

const speedLua = ({ name, ms }) => `-- tanker speed ${name}${COMMON}local g=find(${text(name)}) if not g then return no("NOT_THERE") end
g:getController():setSpeed(${number(ms, 1)},true) return net.lua2json({ok=true})`;

const homeLua = ({ name, ship }) => `-- tanker home ${name}${COMMON}local g=find(${text(name)}) local s=Unit.getByName(${text(ship)}) if not g or not s then return no("NOT_THERE") end
local p,q,id=g:getUnit(1):getPoint(),s:getPoint(),tonumber(s:getID())
calm(g):setTask({id="Mission",params={airborne=true,route={points={wp(p.x,p.z,p.y,125),wp(q.x,q.z,0,70,nil,"Land","Landing",id)}}}}) return net.lua2json({ok=true})`;

const fuelLua = (names) => `-- tanker fuel ${names.join(' ')}${COMMON}local fuel={}
for _,name in ipairs({${names.map(text).join(',')}}) do local g=find(name) if g then local u=g:getUnit(1) fuel[name]=u:getFuel()*u:getDesc().fuelMassMax end end return net.lua2json({ok=true,fuel=fuel})`;

module.exports = { tacanHz, spawnLua, startLua, routeLua, speedLua, homeLua, fuelLua };
