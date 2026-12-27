'use strict';

// The Lua the ships are steered with in DCS (docs/adr/0224; measured, design §5a): a new way for each of them, all in one call. Pure text;
// who sends it is dcs-ships.js. An order in DCS is a whole group's. So a ship is ordered only while she is the only one of
// her group: the others would be dragged along, and the group is then not ours to move.
// Each way begins where DCS has the ship at that moment. Speeds are m/s; places go over as latitude and longitude.

const { MS_PER_KT } = require('../../../units');
const { number, text } = require('../../../traffic/dcs-lua.js');

const point = ({ lat, lon, kt }) => `{${number(lat, 6)},${number(lon, 6)},${number(kt * MS_PER_KT, 2)}}`;

/**
 * `{ ok, left = { { name, why }, … } }`: `left` those that got no way, NOT_THERE or IN_A_GROUP.
 * @param {{ name, points: { lat, lon, kt }[] }[]} ships by DCS unit name
 */
function shipsRouteLua(ships) {
  return `-- ships route
local function wp(x,y,v) return {x=x,y=y,alt=0,type="Turning Point",action="Turning Point",speed=v,speed_locked=true,ETA=0,ETA_locked=false,task={id="ComboTask",params={tasks={}}}} end
local left={}
for _,s in ipairs({${ships.map(({ name, points }) => `{${text(name)},{${points.map(point).join(',')}}}`).join(',')}}) do
 local u=Unit.getByName(s[1]) local g=u and u:isExist() and u:getGroup()
 if not g then left[#left+1]={name=s[1],why="NOT_THERE"} elseif g:getSize()~=1 then left[#left+1]={name=s[1],why="IN_A_GROUP"} else
  local p=u:getPoint() local way={wp(p.x,p.z,s[2][1][3])}
  for _,q in ipairs(s[2]) do local m=coord.LLtoLO(q[1],q[2]) way[#way+1]=wp(m.x,m.z,q[3]) end
  g:getController():setTask({id="Mission",params={airborne=false,route={points=way}}}) end end
return net.lua2json({ok=true,left=left})`;
}

module.exports = { shipsRouteLua };
