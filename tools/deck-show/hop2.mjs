// node hop2.mjs: the replaced tow bar of hop.mjs, stepped by the mission itself at 10, 20 and 40 a second, 1.5 m/s.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [-48, -14], jet: 'CRCDECK-CVN72-310' });
const [f, r] = s.spot();
for (const hz of [10, 20, 40]) {
  await s.note(`TOW BAR ${hz} steps a second: 12 m and back`, 15);
  await s.mission(`local t0,n,old=timer.getTime(),0,nil
local function step()
  local t=timer.getTime()-t0 local d=t*1.5 if d>12 then d=24-d end
  if old then local o=StaticObject.getByName(old) if t>16 then if o then o:destroy() end return end end
  n=n+1 local name="SHOW-hop${hz}-"..n
  coalition.addStaticObject(u:getCountry(),{name=name,type="ERO_MD1_TowBar",category="Fortifications",heading=0,x=p.p.x,y=p.p.z,linkUnit=u:getID(),linkOffset=true,offsets={x=${f}+d,y=${r},angle=0}})
  if old then local o=StaticObject.getByName(old) if o then o:destroy() end end
  old=name
  return timer.getTime()+${1 / hz}
end
timer.scheduleFunction(step,nil,timer.getTime()+0.5) return net.lua2json({})`);
  await nap(20000);
}
process.exit(0);
