// node guide.mjs: J08 hand-guided. DCS flies the SH-60 to its hover astern ("Land" task); from there the deck add-on's nudge carries it over spot 8 (aft starboard) and lowers it on.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
const parse = x => { while (typeof x === 'string') x = JSON.parse(x); return x; };
const SPOT = [-94.8, 32.2], DECK = 21.6, HIGH = 44, SIDE = 85; // in from the right: first abeam the spot, SIDE m off her middle and HIGH m up, then down and left onto it
const gone = () => s.mission('local g=Group.getByName("SHOW-g") if g then g:destroy() end return net.lua2json({})');
const look = async () => parse(await s.mission('local w=Unit.getByName("SHOW-g-1") if not w then return net.lua2json({gone=true}) end local a=w:getPoint() local f,r=F(a) return net.lua2json({f=f,r=r,alt=a.y,id=w.id_,ship=u.id_,x=a.x,y=a.y,z=a.z})'));
try {
  await gone(); await nap(1500);
  await s.mission(`local function P2(f,r) local x,z=P(f,r) return x,z end local h=math.atan2(p.x.z,p.x.x) local x,z=P2(-800,300) local x2,z2=P2(2000,300)
coalition.addGroup(u:getCountry(),Group.Category.HELICOPTER,{name="SHOW-g",task="Transport",route={points={{x=x,y=z,alt=80,alt_type="BARO",type="Turning Point",action="Turning Point",speed=25},{x=x2,y=z2,alt=80,alt_type="BARO",type="Turning Point",action="Turning Point",speed=25}}},
units={{name="SHOW-g-1",type="SH-60B",skill="High",x=x,y=z,alt=80,alt_type="BARO",speed=25,heading=h,payload={pylons={},fuel=900,flare=0,chaff=0,gun=0}}}}) return net.lua2json({})`);
  await nap(3000);
  await s.mission(`local g=Group.getByName("SHOW-g") local x,z=P(${SPOT}) g:getController():setTask({id="Land",params={point={x=x,y=z},durationFlag=true,duration=600}}) return net.lua2json({ok=true})`);
  await s.note('HELICOPTER from behind on the RIGHT side. Then WE fly it: abeam, high, then down and left onto the elevator.', 30);
  const first = await look();
  console.log('load', await s.hook(`local l=package.loadlib(lfs.writedir()..[[Scripts\\\\SourceGround\\\\source_ground.dll]],"luaopen_source_ground") S.sg=l() return tostring(S.sg.open())`));
  console.log('guide', await s.hook(`
local id,ship=${first.id},${first.ship}
S.g={phase="wait"}
local g=S.g
if not S.frameBare then S.frameBare=S.frame end
local function step()
  if g.phase=="done" then return end
  local now=DCS.getModelTime() local dt=g.was and math.min(now-g.was,0.1) or 0 g.was=now
  local x,y,z=S.sg.pose(id) local sx,sy,sz,h=S.sg.pose(ship)
  if not x or not sx then g.phase="lost" return end
  local c,n=math.cos(h),math.sin(h) local dx,dz=x-sx,z-sz local f,r=dx*c+dz*n,dz*c-dx*n
  g.f,g.r,g.y=f,r,y
  if g.phase=="wait" then
    if math.abs(f-(${SPOT[0]}))<900 then g.phase="abeam" g.tf,g.tr,g.ty=f,r,y else return end
  end
  if dt<=0 then return end
  local function go(wantF,wantR,wantY,most) -- moves the wanted place along, slower as it arrives
    local ef,er,ey=wantF-g.tf,wantR-g.tr,wantY-g.ty local d=math.sqrt(ef*ef+er*er+ey*ey)
    local v=math.min(most,math.max(1.2,d*0.25))*dt
    if d>v then g.tf,g.tr,g.ty=g.tf+ef/d*v,g.tr+er/d*v,g.ty+ey/d*v else g.tf,g.tr,g.ty=wantF,wantR,wantY end
    return d<0.5 and math.abs(f-wantF)<2 and math.abs(r-wantR)<2 and math.abs(y-wantY)<1.5
  end
  if g.phase=="abeam" then if go(${SPOT[0]},${SIDE},${HIGH},24) then g.phase="in" end
  elseif g.phase=="in" then if go(${SPOT[0]},${SPOT[1]},${DECK}+7,5) then g.phase="down" end
  elseif g.phase=="down" then
    go(${SPOT[0]},${SPOT[1]},${DECK},0.9)
    if g.ty<=${DECK} and y<${DECK}+0.4 then g.downAt=g.downAt or now if now-g.downAt>25 then g.phase="done" return end end
  end
  local wf,wr=g.tf-f,g.tr-r
  local function cl(v) return math.max(-0.45,math.min(0.45,v)) end
  local bx,bz=wf*c-wr*n,wf*n+wr*c
  S.sg.nudge(id,cl(bx),cl(g.ty-y),cl(bz))
end
S.frame=function() S.frameBare() local ok,e=pcall(step) if not ok then g.err=tostring(e) g.phase="done" end end
return "ok"`));
  for (let i = 0; i < 120; i++) {
    const t = await s.hook('local g=S.g return g.phase..(g.f and string.format(" f %.0f r %.0f y %.1f",g.f,g.r,g.y) or "")..(g.err or "")');
    const h = await look(); if (h.gone) { console.log(i * 2, 'gone', t); break; }
    if (i % 3 === 0) console.log(i * 2, 's', t);
    if (i % 5 === 0) await s.mission(`trigger.action.illuminationBomb({x=${h.x},y=${h.y + 200},z=${h.z}},700000) return net.lua2json({})`);
    if (String(t).startsWith('done')) break;
    await nap(2000);
  }
} finally {
  await s.hook('if S.g then S.g.phase="done" end if S.frameBare then S.frame=S.frameBare end return "off"');
  await s.note('Guiding off. Helicopter stays 20 s, then is removed.', 20); await nap(20000); await gone();
}
process.exit(0);
