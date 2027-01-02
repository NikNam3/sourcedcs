// node barend.mjs [remove]: a tow bar lying still aft of amidships, ring end forward, and a white tyre where I think each end is (ring 1.62 m, fork 2.49 m from its middle).
import { connect } from './dcs.mjs';
const d = connect(), names = ['SHOW-end-bar', 'SHOW-end-ring', 'SHOW-end-fork', 'SHOW-obar-load', 'SHOW-obox-load'];
const F = -40, R = 4;
console.log(await d.mission(`for _,n in ipairs({${names.map(n => `"${n}"`).join(',')}}) do local o=StaticObject.getByName(n) if o then o:destroy() end end
for _,n in ipairs({"SHOW-obar","SHOW-obox"}) do local g=Group.getByName(n) if g then g:destroy() end end ${process.argv[2] === 'remove' ? 'return net.lua2json({removed=true})' : ''}
local u for _,g in ipairs(coalition.getGroups(2)) do for _,x in ipairs(g:getUnits()) do if x:getTypeName()=="CVN_72" then u=u or x end end end local p=u:getPosition() local h=math.atan2(p.x.z,p.x.x)
local function put(name,type,shape,cat,f,r,turn) coalition.addStaticObject(u:getCountry(),{name=name,type=type,shape_name=shape,category=cat,x=p.p.x+p.x.x*f+p.z.x*r,y=p.p.z+p.x.z*f+p.z.z*r,heading=h+math.rad(turn),linkUnit=u:getID(),linkOffset=true,offsets={x=f,y=r,angle=math.rad(turn)}}) end
put("SHOW-end-bar","CAM_TOW_Bar01","CAM_TOW_Bar01","ADEquipment",${F},${R},180)
put("SHOW-end-ring","White_Tyre","H-tyre_W","Fortifications",${F + 1.62},${R},0)
put("SHOW-end-fork","White_Tyre","H-tyre_W","Fortifications",${F - 2.49},${R},0)
trigger.action.outText("Tow bar aft of amidships. A white TYRE on each end where I think it is. On the ends, inside, or beyond?",40) return net.lua2json({ok=true})`));
process.exit(0);
