import { connect } from './dcs.mjs';
const d = connect();
console.log(await d.hook('local o={} for _,t in ipairs({"FA-18C_hornet","F-14B"}) do for _,a in ipairs({"nose_gear_pos","main_gear_pos","length"}) do local v=DCS.getUnitTypeAttribute(t,a) o[#o+1]=t.." "..a.." "..(type(v)=="table" and table.concat({tostring(v[1] or v.x),tostring(v[2] or v.y),tostring(v[3] or v.z)},",") or tostring(v)) end end return table.concat(o," | ")'));
process.exit(0);
