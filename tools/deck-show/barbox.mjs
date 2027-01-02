// node barbox.mjs: DCS's own bounding box of the tow bar (a static is made below the sea, asked, removed).
import { connect } from './dcs.mjs';
const d = connect();
console.log(await d.mission(`local u for _,g in ipairs(coalition.getGroups(2)) do for _,x in ipairs(g:getUnits()) do if x:getTypeName()=="CVN_72" then u=u or x end end end local p=u:getPosition().p
coalition.addStaticObject(u:getCountry(),{name="SHOW-box",type="CAM_TOW_Bar01",shape_name="CAM_TOW_Bar01",category="ADEquipment",x=p.x,y=p.z+2000,heading=0})
local o=StaticObject.getByName("SHOW-box") if not o then return net.lua2json({none=true}) end local ok,desc=pcall(function() return o:getDesc() end) local b=ok and desc and desc.box
o:destroy() return net.lua2json({box=b or "none"})`));
process.exit(0);
