// Read only: what of mine is on the ship, where (metres ahead and right of her middle, height), and what is being reported.
import { connect } from './dcs.mjs';
const d = connect();
console.log(await d.mission(`local u for _,g in ipairs(coalition.getGroups(2)) do for _,x in ipairs(g:getUnits()) do if x:getTypeName()=="CVN_72" then u=x end end end local p=u:getPosition() local o={}
local function at(n,x) local a=x:getPoint() local dx,dz=a.x-p.p.x,a.z-p.p.z o[#o+1]=string.format("%s %s f %.1f r %.1f y %.1f",n,x:getTypeName(),dx*p.x.x+dz*p.x.z,dx*p.z.x+dz*p.z.z,a.y) end
for s=0,2 do for _,s2 in ipairs(coalition.getStaticObjects(s)) do if s2:getName():find("^SHOW") then at(s2:getName(),s2) end end for _,g in ipairs(coalition.getGroups(s)) do if g:getName():find("^SHOW") then at(g:getName(),g:getUnit(1)) end end end return table.concat(o,"\\n")`));
console.log(await d.hook('local o={} for n,m in pairs(SDCS_SHOW.movers) do o[#o+1]=n.." lower "..tostring(m.lower)..(m.man and " over man "..m.man or "") end return table.concat(o,", ").." | err "..tostring(SDCS_SHOW.err)'));
process.exit(0);
