import { connect } from './dcs.mjs';
const d = connect();
console.log(await d.hook('local o={} for _,i in ipairs(net.get_player_list()) do local p=net.get_player_info(i) o[#o+1]=p.name.." side "..tostring(p.side).." slot "..tostring(p.slot) end return table.concat(o," | ")'));
console.log(await d.mission(`local u for _,g in ipairs(coalition.getGroups(2)) do for _,x in ipairs(g:getUnits()) do if x:getTypeName()=="CVN_72" then u=x end end end
local p=u:getPosition() local o={}
for _,g in ipairs(coalition.getGroups(2,0)) do local x=g:getUnit(1) if x and x:isExist() then local a=x:getPoint() local dx,dz=a.x-p.p.x,a.z-p.p.z local f,r=dx*p.x.x+dz*p.x.z,dx*p.z.x+dz*p.z.z
 if math.abs(f)<180 and math.abs(r)<60 then o[#o+1]=g:getName()..(x:isActive() and "" or " (late)")..string.format(" %.0f %.0f %.0f",f,r,a.y) end end end
local s={} for _,x in ipairs(coalition.getStaticObjects(2)) do local a=x:getPoint() if math.abs(a.x-p.p.x)<200 and math.abs(a.z-p.p.z)<200 then s[#s+1]=x:getTypeName() end end
return net.lua2json({jets=#o,list=table.concat(o,"; "),statics=#s,types=table.concat(s,", ")})`));
process.exit(0);
