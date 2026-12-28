'use strict';

// The Lua the recovery tanker is flown with in DCS (docs/adr/0225; tried in DCS on 2026-12-26, design §6): the common one (flown/dcs-flown-lua.js) with the tanker's
// task and beacon. Pure text; who sends it is flown/orders.js.
//   spawnLua   engines off, on her side: a tanker for players and a jet that lands on her are both on it. Without a free spot nothing is made
//   startLua   engines on. It answers DCS's object ids of it and of the ship: with them it is let taxi (taxi.js)
//   routeLua   a new way, the tanker's task on its first point. It throws a jet off the hose
//   speedLua   only faster or slower; 15 kt more or less keep a jet on the hose
//   homeLua    back to the ship, light enough for the wires: DCS lets no aircraft dump fuel, so one with more is made again where it flies, with the same
//              name and less fuel. By day and in good weather it flies Case I, else DCS's own Case III, up to 38 NM out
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

/** @param {{ name, ship, type, side, callsign, mhz }} d `ship` her DCS unit name */
const spawnLua = (d) => flown.spawnLua({ ...d, what, tasks, how: HOW });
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
