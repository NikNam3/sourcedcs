// node ailaunch.mjs: an AI Hornet with engines running is made on the deck, let taxi, and the crew of the catapult it goes to is given it (P10). At night: are the wands lit?
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
const ship = s.ids.obj, CATS = { 1: [41, 17], 2: [38, -3], 3: [-67, -19], 4: [-82, -32] };
const gone = () => s.mission('local g=Group.getByName("SHOW-ai") if g then g:destroy() end return net.lua2json({})');
const look = () => s.mission('local w=Unit.getByName("SHOW-ai-1") if not w then return net.lua2json({gone=true}) end local f,r=F(w:getPoint()) return net.lua2json({f=f,r=r,alt=w:getPoint().y,id=w.id_,shipId=u.id_})');
await gone(); await nap(2000);
await s.mission(`local q=u:getPoint() local h=math.atan2(u:getPosition().x.z,u:getPosition().x.x)
local function p(x,z,alt,kind,action) local t={x=x,y=z,alt=alt,alt_type="BARO",type=kind,action=action,speed=150,speed_locked=true,ETA=0,ETA_locked=false,formation_template="",task={id="ComboTask",params={tasks={}}}} if kind:find("TakeOff") then t.linkUnit=u:getID() t.helipadId=u:getID() t.ETA_locked=true end return t end
coalition.addGroup(u:getCountry(),Group.Category.AIRPLANE,{name="SHOW-ai",task="Nothing",uncontrolled=false,x=q.x,y=q.z,route={points={p(q.x,q.z,20,"TakeOffParkingHot","From Parking Area Hot"),p(q.x+30000*math.cos(h),q.z+30000*math.sin(h),1500,"Turning Point","Turning Point")}},
units={{name="SHOW-ai-1",type="FA-18C_hornet",skill="High",x=q.x,y=q.z,alt=20,alt_type="BARO",speed=0,heading=h,onboard_num="311",payload={pylons={},fuel=2500,flare=0,chaff=0,gun=0}}}}) return net.lua2json({})`);
await nap(3000);
const first = await look(); console.log('made', JSON.stringify(first));
if (first.gone) throw new Error('DCS made no jet');
try {
  await s.note('AI HORNET 311 is on deck, engines running. Watch it and the catapult crew: when do wands light?', 30);
  const hello = await s.hook(`return SOURCE_GROUND.call('{"do":"hello"}')`);
  const mission = (typeof hello === 'string' ? JSON.parse(hello) : hello).mission;
  console.log('taxi', JSON.stringify(await s.hook(`return SOURCE_GROUND.call(${JSON.stringify(JSON.stringify({ do: 'deckTaxi', mission, shipId: first.shipId, id: first.id }))})`)));
  let cat = 0, left = null;
  for (let i = 0; i < 600; i++) {
    const j = await look(); if (j.gone) { console.log('jet gone'); break; }
    if (i % 15 === 0) console.log(i, 's f', j.f.toFixed(0), 'r', j.r.toFixed(0), 'alt', j.alt.toFixed(0));
    if (!cat) for (const [c, [f, r]] of Object.entries(CATS)) if (Math.hypot(j.f - f, j.r - r) < 35 && !cat) {
      cat = +c; await s.hook(`return S.d.assign(${ship},${c},${j.id},1)`); console.log('catapult', c, await s.hook(`return S.d.crew(${ship},${c},1)`));
      await s.note(`Catapult ${c}: its crew has the jet now. Wands lit?`, 60);
    }
    if (left === null && (j.alt > 45 || Math.hypot(j.f, j.r) > 250)) { left = i; console.log('launched at', i, 's'); }
    if (left !== null && i - left > 20) break;
    await nap(1000);
  }
  console.log('catapult', cat, left === null ? 'no launch' : 'launched');
} finally {
  for (let c = 1; c <= 4; c++) { await s.hook(`return S.d.assign(${ship},${c},0,1)`); await s.hook(`return S.d.crew(${ship},${c},1)`); }
  await gone(); await s.note('AI jet removed', 8);
}
process.exit(0);
