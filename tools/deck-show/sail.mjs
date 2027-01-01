// node sail.mjs <m/s>: the ship sails straight ahead on her heading; node sail.mjs 0 stops her.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const v = Number(process.argv[2] ?? 8);
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
console.log(await s.mission(v > 0
  ? `local g=u:getGroup() local q=u:getPosition() local h=math.atan2(q.x.z,q.x.x)
     local function wp(d) return {x=q.p.x+d*math.cos(h),y=q.p.z+d*math.sin(h),type="Turning Point",action="Turning Point",speed=${v},speed_locked=true,ETA=0,ETA_locked=false,alt=0,alt_type="BARO",task={id="ComboTask",params={tasks={}}}} end
     trigger.action.groupContinueMoving(g) g:getController():setTask({id="Mission",params={route={points={wp(0),wp(20000)}}}}) return net.lua2json({ordered=${v}})`
  : `local g=u:getGroup() local q=u:getPosition() local function wp(d) return {x=q.p.x+d*q.x.x,y=q.p.z+d*q.x.z,type="Turning Point",action="Turning Point",speed=0.01,speed_locked=true,ETA=0,ETA_locked=false,alt=0,alt_type="BARO",task={id="ComboTask",params={tasks={}}}} end g:getController():setTask({id="Mission",params={route={points={wp(0),wp(50)}}}}) return net.lua2json({stopping=true})`));
await nap(v > 0 ? 25000 : 1000);
console.log(await s.mission('local w=u:getVelocity() return net.lua2json({metresPerSecond=math.sqrt(w.x*w.x+w.z*w.z)})'));
process.exit(0);
