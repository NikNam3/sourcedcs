// node bartune.mjs [tiltDeg upCm bowCm] | off: the tilted tow bar stays on deck; run again with other numbers and it changes at once. bowCm is on top of the H sin(tilt) correction.
import { connect } from './dcs.mjs';
import { openStage } from './stage.mjs';
import { rig } from './features/machines.mjs';
const d = connect();
const off = async () => { await d.hook('local S=SDCS_SHOW S.movers.tl=nil if S.dbare then S.d=S.dbare end S.tune=nil return "off"'); await d.mission('local m=StaticObject.getByName("SHOW-tl-mark") if m then m:destroy() end local fl=StaticObject.getByName("SHOW-tl-flat") if fl then fl:destroy() end local o=StaticObject.getByName("SHOW-tl-load") if o then o:destroy() end local g=Group.getByName("SHOW-tl") if g then g:destroy() end return net.lua2json({})'); };
if (process.argv[2] === 'off') { await off(); process.exit(0); }
const [tilt = 6, up = 5, bow = 0] = process.argv.slice(2).map(Number);
if (![tilt, up, bow].every(Number.isFinite) || Math.abs(tilt) > 19) throw new Error('tiltDeg upCm bowCm');
if (String(await d.hook('return tostring(SDCS_SHOW and SDCS_SHOW.tune ~= nil and SDCS_SHOW.movers.tl ~= nil)')) !== 'true') {
  const s = await openStage(d, { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
  await off();
  if (String(await s.hook('S.tl=S.tl or package.loadlib(lfs.writedir()..[[Scripts\\\\SourceGround\\\\showtilt.dll]],"luaopen_trial")() return tostring(S.tl and S.tl.tell ~= nil)')) !== 'true') throw new Error('showtilt.dll is not there');
  const bar = await rig(s, 'tl', { type: 'CAM_TOW_Bar01', shape: 'CAM_TOW_Bar01', category: 'ADEquipment' }, [-40, 10], { base: 'Soldier M4', deg: 180 });
  await s.hook(`S.tune={q=0,up=0,bow=0,H=${bar.lower}} S.dbare=S.dbare or S.d local T=S.tl S.d=setmetatable({tell=function(id,i,f,y,r,h,vx,vy,vz,now) local t=S.tune if t and id==${bar.id} then local q=math.rad(t.q) return T.tell(id,i,f+t.H*math.sin(q)+t.bow,y+t.up,r,h,vx,vy,vz,now,t.q) end return S.dbare.tell(id,i,f,y,r,h,vx,vy,vz,now) end},{__index=S.dbare}) return "tilted"`);
  await d.mission('local u for _,g in ipairs(coalition.getGroups(2)) do for _,x in ipairs(g:getUnits()) do if x:getTypeName()=="CVN_72" then u=u or x end end end local p=u:getPosition() coalition.addStaticObject(u:getCountry(),{name="SHOW-tl-mark",type="White_Tyre",shape_name="H-tyre_W",category="Fortifications",x=p.p.x+p.x.x*-40.05+p.z.x*4,y=p.p.z+p.x.z*-40.05+p.z.z*4,heading=0,linkUnit=u:getID(),linkOffset=true,offsets={x=-40.05,y=4,angle=0}}) return net.lua2json({})');
  await s.drive('tl', bar, [[-40, 4], [-40, 4]], { speed: 0 });
}
console.log(await d.hook(`local t=SDCS_SHOW.tune t.q=${tilt} t.up=${up / 100} t.bow=${bow / 100} return "tilt ${tilt}, up ${up} cm, bow ${bow} cm"`));
process.exit(0);
