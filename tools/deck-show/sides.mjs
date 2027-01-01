import { connect } from './dcs.mjs';
const d = connect();
console.log(await d.mission(`local u for _,g in ipairs(coalition.getGroups(2)) do for _,x in ipairs(g:getUnits()) do if x:getTypeName()=="CVN_72" then u=x end end end local p=u:getPosition()
local o={} local function at(n,x) if not x then o[#o+1]=n.." gone" return end local a=x:getPoint() local dx,dz=a.x-p.p.x,a.z-p.p.z o[#o+1]=string.format("%s f %.2f r %.2f y %.2f",n,dx*p.x.x+dz*p.x.z,dx*p.z.x+dz*p.z.z,a.y) end
at("raised truck",Unit.getByName("SHOW-raised-1")) at("raised load",StaticObject.getByName("SHOW-raised-load")) at("plain truck",Unit.getByName("SHOW-plain-1")) at("plain load",StaticObject.getByName("SHOW-plain-load")) return table.concat(o," | ")`));
process.exit(0);
