'use strict';

// The Lua for the cold jets on a ship's deck (docs/adr/0227; tried in DCS on 2026-12-26). Pure text; who sends it is index.js. A cold jet is a display
// object tied to the ship: it sails with her, nobody can fly it, and DCS has it where it was put until it is taken away.
//   workLua({ ship, prefix, gone, put })   takes away, then puts; `put` [{ name, shown, category, side, f, r, h }], metres ahead and right of her, degrees from her
//                                          bow. One of a name that is there already is replaced
//   lookLua({ ship, prefix })              what stands there: `{ ok, jets = { [name] = { f, r, h } }, shipId, wing = { [side] = id }, isMoreToCome }`; `wing` the aircraft of
//                                          the mission named so, by DCS's object ids, 0 for one that is still to come: it is called, and DCS puts it on the next free spot
//   startLua({ ship, prefix, sides })      those are told to start: without fuel nothing on them runs, but only then do players see them move
//   liftLua({ ship, no, isDown })          an elevator, by the server's mod for the elevators (BAC_MENU). `{ ok = false, why = "NO_MOD" }` without it
// Each answers `{ ok }` or `{ ok = false, why }`.

const { number, text } = require('../../../traffic/dcs-lua.js');

const COMMON = `
local function no(why) return net.lua2json({ok=false,why=why}) end
`;
const HER = (ship) => `local u=Unit.getByName(${text(ship)}) if not u or not u:isExist() then return no("NO_SHIP") end local p=u:getPosition() local h=math.atan2(p.x.z,p.x.x)\n`;

const jet = ({ name, shown, category, side, f, r, h }) => `{${text(name)},${text(shown)},${text(side)},${number(f, 1)},${number(r, 1)},${number(h, 0)},${text(category)}}`;

function workLua({ ship, gone, put }) {
  return `-- deck work ${ship}${COMMON}${HER(ship)}local function away(n) local o=StaticObject.getByName(n) if o and o:isExist() then o:destroy() end end
for _,n in ipairs({${gone.map(text).join(',')}}) do away(n) end
local why=nil
for _,j in ipairs({${put.map(jet).join(',')}}) do away(j[1]) local a=math.rad(j[6])
 local done,e=pcall(coalition.addStaticObject,u:getCountry(),{name=j[1],type=j[2],category=j[7],livery_id="",onboard_num=j[3],x=p.p.x+p.x.x*j[4]+p.z.x*j[5],y=p.p.z+p.x.z*j[4]+p.z.z*j[5],heading=h+a,linkUnit=u:getID(),linkOffset=true,offsets={x=j[4],y=j[5],angle=a}})
 if not done then why=tostring(e) end end
if why then return no(why) end return net.lua2json({ok=true})`;
}

function lookLua({ ship, prefix }) {
  return `-- deck look ${ship}${COMMON}${HER(ship)}local jets={} local n0=${text(prefix)}
for s=0,2 do for _,o in ipairs(coalition.getStaticObjects(s)) do local n=o:getName() if string.sub(n,1,#n0)==n0 then local q=o:getPosition() local dx,dy,dz=q.p.x-p.p.x,q.p.y-p.p.y,q.p.z-p.p.z
 jets[n]={dx*p.x.x+dy*p.x.y+dz*p.x.z,dx*p.z.x+dy*p.z.y+dz*p.z.z,math.deg(math.atan2(q.x.z,q.x.x)-h)} end end end
local wing,more={},false
for s=0,2 do for _,c in ipairs({0,1}) do for _,g in ipairs(coalition.getGroups(s,c)) do local n=g:getName() if string.sub(n,1,#n0)==n0 then local x=g:getUnit(1)
 if x and x:isExist() and x:isActive() then wing[string.sub(n,#n0+1)]=x.id_ else wing[string.sub(n,#n0+1)]=0 more=true pcall(g.activate,g) end end end end end
return net.lua2json({ok=true,jets=jets,shipId=u.id_,wing=wing,isMoreToCome=more})`;
}

function liftLua({ ship, no, isDown }) {
  return `-- deck lift ${ship}${COMMON}${HER(ship)}if not BAC_MENU or not BAC_MENU.queueNative then return no("NO_MOD") end
local done,e=pcall(BAC_MENU.queueNative,u,${number(Number(no), 0)},${isDown ? 'true' : 'false'},0) if not done then return no(tostring(e)) end return net.lua2json({ok=true})`;
}

function startLua({ ship, prefix, sides }) {
  return `-- deck start ${ship}${COMMON}for _,n in ipairs({${sides.map(s => text(prefix + s)).join(',')}}) do local g=Group.getByName(n) if not g then return no("GONE "..n) end
 local done,e=pcall(function() g:getController():setCommand({id="Start",params={}}) end) if not done then return no(tostring(e)) end end
return net.lua2json({ok=true})`;
}

module.exports = { workLua, lookLua, startLua, liftLua };
