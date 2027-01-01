// node inbound.mjs: an AI Hornet 6 nm astern, ordered to land; lights set to recovery once. While it comes in: 15 s plain, 10 s wave-off, 10 s cut. It is removed 600 m out.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
await s.hook('S.f8=S.f8 or package.loadlib(lfs.writedir()..[[Scripts\\SourceGround\\showwave.dll]],"luaopen_trial")() return tostring(S.f8 ~= nil)');
const station = (c, v) => s.hook(`return S.f8.station(${s.ids.obj},${c},${v})`);
const gone = () => s.mission('local g=Group.getByName("SHOW-inbound") if g then g:destroy() end return net.lua2json({})');
const look = () => s.mission('local w=Unit.getByName("SHOW-inbound-1") if not w then return net.lua2json({gone=true}) end local f,r=F(w:getPoint()) return net.lua2json({f=f,r=r,alt=w:getPoint().y})');
await gone();
await s.mission(`local q=u:getPosition() local h=math.atan2(q.x.z,q.x.x) local x,z=q.p.x-20000*math.cos(h),q.p.z-20000*math.sin(h)
local function p(t) t.alt,t.alt_type,t.speed,t.speed_locked,t.ETA,t.ETA_locked,t.formation_template=t.alt or 366,"BARO",80,true,0,false,"" t.task={id="ComboTask",params={tasks={}}} return t end
coalition.addGroup(u:getCountry(),Group.Category.AIRPLANE,{name="SHOW-inbound",task="Nothing",x=x,y=z,route={points={p({x=x,y=z,type="Turning Point",action="Turning Point"}),p({x=q.p.x,y=q.p.z,type="Land",action="Landing",linkUnit=u:getID(),helipadId=u:getID()})}},
units={{name="SHOW-inbound-1",type="FA-18C_hornet",skill="Excellent",x=x,y=z,alt=366,alt_type="BARO",speed=80,heading=h,payload={pylons={},fuel=2000,flare=0,chaff=0,gun=0}}}}) return net.lua2json({})`);
await s.lights(2);
const ids = await s.mission('local w=Unit.getByName("SHOW-inbound-1") return net.lua2json({id=w.id_, shipId=u.id_})');
const hello = await s.hook(`return SOURCE_GROUND.call('{"do":"hello"}')`);
console.log('hook', JSON.stringify(hello));
const approach = () => s.hook(`return SOURCE_GROUND.call(${JSON.stringify(JSON.stringify({ do: 'deckApproach', mission: hello.mission, shipId: ids.shipId, id: ids.id, inMin: 0, angels: 1.2, nm: 10 }))})`);
await nap(3000);
for (let i = 0; i < 5; i++) { const a = await approach(); console.log('approach', JSON.stringify(a)); if (a.isSet === true || String(a).includes('"isSet":true')) break; await nap(2000); }
try {
  await s.note('LENS: a Hornet is inbound from 11 nm. Lights set to recovery once. Is the lens STEADY?', 30);
  let step = 0, t0 = Date.now();
  for (let i = 0; i < 300; i++) {
    const j = await look(); if (j.gone) { console.log('jet gone'); break; }
    const far = Math.hypot(j.f, j.r), t = (Date.now() - t0) / 1000;
    if (i % 10 === 0) console.log(t.toFixed(0), 's, jet', far.toFixed(0), 'm, f', j.f.toFixed(0), 'alt', j.alt.toFixed(0));
    if (far < 600) break;
    if (step === 0 && t > 60) { step = 1; await s.note('WAVE OFF: red', 10); console.log(await station(3, 1), await approach()); }
    if (step === 1 && t > 72) { step = 2; await station(3, 0.5); await s.note('CUT: green', 10); console.log(await station(2, 1)); }
    if (step === 2 && t > 84) { step = 3; await station(2, 0); console.log(await station(1, 0)); await s.note('Back to normal: is the lens still steady?', 20); }
    await nap(1000);
  }
} finally {
  await station(1, 0); await gone(); await s.note('Jet removed', 8);
}
process.exit(0);
