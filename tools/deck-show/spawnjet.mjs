// node spawnjet.mjs: one parked, uncontrolled AI Hornet "CRCDECK-CVN72-310" on the carrier, made as the mission's own deck jets are.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
console.log(await s.mission(`local q=u:getPoint()
local function p(t) t.x,t.y,t.alt,t.alt_type,t.speed_locked,t.ETA,t.ETA_locked,t.formation_template=q.x,q.z,20,"BARO",true,0,true,"" t.task={id="ComboTask",params={tasks={}}} return t end
coalition.addGroup(u:getCountry(),Group.Category.AIRPLANE,{name="CRCDECK-CVN72-310",task="Nothing",uncontrolled=true,hidden=true,x=q.x,y=q.z,
 route={points={p({speed=70,type="TakeOffParking",action="From Parking Area",linkUnit=u:getID(),helipadId=u:getID()})}},
 units={{name="CRCDECK-CVN72-310",type="${process.env.JET_TYPE ?? "FA-18C_hornet"}",skill="High",x=q.x,y=q.z,alt=20,alt_type="BARO",speed=70,heading=0,onboard_num="310",payload={pylons={},fuel=0,flare=0,chaff=0,gun=0}}}})
return net.lua2json({asked=true})`));
await nap(1500);
const j = await s.jet(); console.log('jet at', j.f, j.r, 'heading', j.h);
await s.mission(`local g=Group.getByName("CRCDECK-CVN72-310") if g then g:getController():setCommand({id="Start",params={}}) end return net.lua2json({})`);
process.exit(0);
