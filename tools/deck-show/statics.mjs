import { connect } from './dcs.mjs';
console.log(await connect().mission(`local u for _,g in ipairs(coalition.getGroups(2)) do for _,x in ipairs(g:getUnits()) do if x:getTypeName()=="CVN_72" then u=x end end end
local p=u:getPosition() local o={} for _,x in ipairs(coalition.getStaticObjects(2)) do local a=x:getPoint() local dx,dz=a.x-p.p.x,a.z-p.p.z local f,r=dx*p.x.x+dz*p.x.z,dx*p.z.x+dz*p.z.z
if math.abs(f)<170 and math.abs(r)<50 and not x:getName():find("^SHOW") then o[#o+1]=string.format("%.0f,%.0f,%.0f",f,r,a.y) end end return table.concat(o," ")`));
process.exit(0);
