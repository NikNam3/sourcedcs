'use strict';

// The Lua the recovery tanker is flown with in DCS (docs/adr/0225; tried in DCS on 2026-12-26, design §6): the common one (flown/dcs-flown-lua.js) with the tanker's
// task and beacon. Pure text; who sends it is flown/orders.js.
//   spawnLua   engines off, on her side: a tanker for players and a jet that lands on her are both on it. Without a free spot nothing is made
//   startLua   engines on. It answers DCS's object ids of it and of the ship: with them it is let taxi (taxi.js)
//   routeLua   a new way, the tanker's task on its first point. It throws a jet off the hose
//   speedLua   only faster or slower; 15 kt more or less keep a jet on the hose
//   homeLua    back to the ship, light enough for the wires: DCS lets no aircraft dump fuel, so one with more is made again where it flies, with the same
//              name and less fuel. From where, and what comes after it: homing.js
//   fuelLua    what they have, kilograms

const { number, text } = require('../../../traffic/dcs-lua.js');
const { TANKER } = require('../../../ship/tanker/tuning.js');
const flown = require('../flown/dcs-flown-lua.js');

const what = 'tanker';
const tasks = '{{enabled=true,auto=true,id="Tanker",number=1,params={}}}';
const HOW = Object.freeze({ category: 'AIRPLANE', task: 'Refueling', isHot: false, check: 'if #deck:getParking(true)==0 then return no("NO_SPOT") end\n', legs: [[0, 11000], [-2.2, 15000]], altM: 760, ms: 125 });

/** The frequency of a TACAN channel, Hz: what the ground station answers on. */
function tacanHz({ channel, band }) {
  const isLow = channel < 64;
  const base = band === 'X' ? (isLow ? 962 : 1151) : (isLow ? 1088 : 1025);
  return (base + channel - (isLow ? 1 : 64)) * 1e6;
}
const beacon = (tacan) => (tacan === null ? '' : `c:setCommand({id="ActivateBeacon",params={type=4,system=${tacan.band === 'X' ? 4 : 5},AA=true,bearing=true,callsign=${text(tacan.ident)},channel=${number(tacan.channel, 0)},modeChannel=${text(tacan.band)},frequency=${number(tacanHz(tacan), 0)},unitId=g:getUnit(1):getID()}})\n`);

/** DCS puts it on the first spot with nothing on it. Those of `hold` it must not take get a display object of its size for some seconds; DCS decides a frame after the call. */
const HOLD_S = 5;
const holdLua = ({ name, type, hold }) => (hold.length === 0 ? '' : `local held={} for i,x in ipairs({${hold.map(({ f, r, h }) => `{${number(f, 1)},${number(r, 1)},${number(h, 0)}}`).join(',')}}) do
 local q=s:getPosition() local a=math.rad(x[3]) held[i]=${text(`${name}-held-`)}..i
 pcall(coalition.addStaticObject,s:getCountry(),{name=held[i],type=${text(type)},category="Planes",x=q.p.x+q.x.x*x[1]+q.z.x*x[2],y=q.p.z+q.x.z*x[1]+q.z.z*x[2],heading=math.atan2(q.x.z,q.x.x)+a,linkUnit=s:getID(),linkOffset=true,offsets={x=x[1],y=x[2],angle=a}}) end
timer.scheduleFunction(function() for _,n in ipairs(held) do local o=StaticObject.getByName(n) if o then o:destroy() end end end,nil,timer.getTime()+${HOLD_S})\n`);
/** @param {{ name, ship, type, side, callsign, mhz, hold? }} d `ship` her DCS unit name; `hold` [{ f, r, h }], spots on her deck it is not to be put on */
const spawnLua = ({ hold = [], ...d }) => flown.spawnLua({ ...d, what, tasks, how: { ...HOW, check: HOW.check + holdLua({ ...d, hold }) } });
/** @param {{ name, ship }} d */
const startLua = ({ name, ship }) => flown.startLua({ what, name, ship });
/** @param {{ name, tacan, points: { lat, lon, altM, ms }[] }} d */
const routeLua = ({ name, tacan, points }) => flown.routeLua({ what, name, points, tasks, more: beacon(tacan) });
const speedLua = ({ name, ms }) => `-- ${what} speed ${name}${flown.COMMON}local g=find(${text(name)}) if not g then return no("NOT_THERE") end
g:getController():setSpeed(${number(ms, 1)},true) return net.lua2json({ok=true})`;
const trapKg = TANKER.trapLb / 2.20462;
const homeLua = ({ name, ship, side, callsign, mhz }) => flown.homeLua({ what, name, ship, ms: 125, landMs: 70, light: { fuelKg: trapKg, task: HOW.task, side, callsign, mhz } });
const fuelLua = (names) => flown.fuelLua({ what, names });

module.exports = { tacanHz, spawnLua, startLua, routeLua, speedLua, homeLua, fuelLua };
