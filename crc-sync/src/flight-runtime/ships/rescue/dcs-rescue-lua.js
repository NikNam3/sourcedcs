'use strict';

// The Lua the rescue helicopter is flown with in DCS (docs/adr/0230): the common one (flown/dcs-flown-lua.js) with its own numbers, and the shutting of the spots it is not
// to stand on. Pure text. Not tried in DCS yet; what is not known is in the design, section 6.
//   shutLua    display helicopters on these spots, tied to the ship, all at once. DCS takes them away again itself after SHUT_SEC, also when nobody asks any more
//   spawnLua   with its rotor turning. Not when one of the display helicopters has gone already: it would stand there
//   routeLua · homeLua · fuelLua   the common ones

const { number, text } = require('../../../traffic/dcs-lua.js');
const { MS_PER_KT } = require('../../../units');
const { RESCUE } = require('../../../ship/rescue/tuning.js');
const flown = require('../flown/dcs-flown-lua.js');

const what = 'rescue';
const SHUT_SEC = 20;
const DISPLAY = 'SH-60B';
const MS = Number((RESCUE.kt * MS_PER_KT).toFixed(1));
const HOW = Object.freeze({ category: 'HELICOPTER', task: 'Transport', isHot: true, legs: [[-2, 1500], [-2.6, 5000]], altM: Math.round(RESCUE.altFt * 0.3048), ms: MS }); // out over the port quarter

const shutName = (name, no) => `${name}-SHUT${no}`;

/** @param {{ name, ship, spots: { no, f, r }[] }} d metres ahead and right of her */
function shutLua({ name, ship, spots }) {
  return `-- ${what} shut ${name}${flown.COMMON}local u=Unit.getByName(${text(ship)}) if not u or not u:isExist() then return no("NO_SHIP") end local p=u:getPosition() local h=math.atan2(p.x.z,p.x.x)
local all={${spots.map(({ no, f, r }) => `{${text(shutName(name, no))},${number(f, 1)},${number(r, 1)}}`).join(',')}}
timer.scheduleFunction(function() for _,j in ipairs(all) do local o=StaticObject.getByName(j[1]) if o and o:isExist() then o:destroy() end end end,nil,timer.getTime()+${SHUT_SEC})
for _,j in ipairs(all) do local done,e=pcall(coalition.addStaticObject,u:getCountry(),{name=j[1],type=${text(DISPLAY)},category="Helicopters",livery_id="",x=p.p.x+p.x.x*j[2]+p.z.x*j[3],y=p.p.z+p.x.z*j[2]+p.z.z*j[3],heading=h,linkUnit=u:getID(),linkOffset=true,offsets={x=j[2],y=j[3],angle=0}})
 if not done then return no(tostring(e)) end end return net.lua2json({ok=true})`;
}

/** @param {{ name, ship, type, side, callsign, mhz, shut: { spots: number[] } }} d `shut` those shut for it */
function spawnLua({ shut, ...d }) {
  const check = `for _,n in ipairs({${shut.spots.map(no => text(shutName(d.name, no))).join(',')}}) do local o=StaticObject.getByName(n) if not o or not o:isExist() then return no("SPOT_OPEN") end end\n`;
  return flown.spawnLua({ ...d, what, how: { ...HOW, check } });
}
const routeLua = ({ name, points }) => flown.routeLua({ what, name, points });
const homeLua = ({ name, ship }) => flown.homeLua({ what, name, ship, ms: MS, landMs: 20 });
const fuelLua = (names) => flown.fuelLua({ what, names });

module.exports = { SHUT_SEC, shutLua, spawnLua, routeLua, homeLua, fuelLua };
