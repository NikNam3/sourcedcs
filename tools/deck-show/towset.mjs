// node towset.mjs (a parked Hornet, the tilted bar at its nose wheel, long end to a tug; aft of amidships). Same arguments: [tiltDeg upCm bowCm] | off: the tilted tow bar stays on deck; run again with other numbers and it changes at once. bowCm is on top of the H sin(tilt) correction.
import { connect } from './dcs.mjs';
import { openStage } from './stage.mjs';
import { rig } from './features/machines.mjs';
const d = connect();
const J = -52, R = 4, RB = R - 0.01, BAR = J + 4.605, TUG = J + 9.98; // nose wheel 2.985 ahead of the jet's middle; bar: 1.62 short end at it, 2.49 long end to the tug; tug faces away from the jet, its mount 2.85 from its middle
const HER = 'local u for _,g in ipairs(coalition.getGroups(2)) do for _,x in ipairs(g:getUnits()) do if x:getTypeName()=="CVN_72" then u=u or x end end end local p=u:getPosition() local h=math.atan2(p.x.z,p.x.x) local function put(n,t,s,c,f,r,turn) coalition.addStaticObject(u:getCountry(),{name=n,type=t,shape_name=s,category=c,x=p.p.x+p.x.x*f+p.z.x*r,y=p.p.z+p.x.z*f+p.z.z*r,heading=h+math.rad(turn),linkUnit=u:getID(),linkOffset=true,offsets={x=f,y=r,angle=math.rad(turn)}}) end ';
const off = async () => { await d.hook('local S=SDCS_SHOW S.movers.tl=nil if S.dbare then S.d=S.dbare end S.tune=nil return "off"'); await d.mission('for _,n in ipairs({"SHOW-tow-jet","SHOW-tow-tug"}) do local m=StaticObject.getByName(n) if m then m:destroy() end end local fl=StaticObject.getByName("SHOW-tl-flat") if fl then fl:destroy() end local o=StaticObject.getByName("SHOW-tl-load") if o then o:destroy() end local g=Group.getByName("SHOW-tl") if g then g:destroy() end return net.lua2json({})'); };
if (process.argv[2] === 'off') { await off(); process.exit(0); }
const [tilt = 5, up = 14, bow = 0] = process.argv.slice(2).map(Number);
if (![tilt, up, bow].every(Number.isFinite) || Math.abs(tilt) > 19) throw new Error('tiltDeg upCm bowCm');
if (String(await d.hook('return tostring(SDCS_SHOW and SDCS_SHOW.tune ~= nil and SDCS_SHOW.movers.tl ~= nil)')) !== 'true') {
  const s = await openStage(d, { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
  await off();
  if (String(await s.hook('S.tl=S.tl or package.loadlib(lfs.writedir()..[[Scripts\\\\SourceGround\\\\showtilt.dll]],"luaopen_trial")() return tostring(S.tl and S.tl.tell ~= nil)')) !== 'true') throw new Error('showtilt.dll is not there');
  const bar = await rig(s, 'tl', { type: 'CAM_TOW_Bar01', shape: 'CAM_TOW_Bar01', category: 'ADEquipment' }, [BAR, 10], { base: 'Soldier M4', deg: 0 });
  await s.hook(`S.tune={q=0,up=0,bow=0,H=${bar.lower}} S.dbare=S.dbare or S.d local T=S.tl S.d=setmetatable({tell=function(id,i,f,y,r,h,vx,vy,vz,now) local t=S.tune if t and id==${bar.id} then local q=math.rad(t.q) return T.tell(id,i,f+t.H*math.sin(q)+t.bow,y+t.up,r,h,vx,vy,vz,now,t.q) end return S.dbare.tell(id,i,f,y,r,h,vx,vy,vz,now) end},{__index=S.dbare}) return "tilted"`);
  await d.mission(HER + `put("SHOW-tow-jet","FA-18C_hornet",nil,"Planes",${J},${R},0) put("SHOW-tow-tug","AS32-31A",nil,"ADEquipment",${TUG},${RB},0) return net.lua2json({})`);
  await s.drive('tl', bar, [[BAR, RB], [BAR, RB]], { speed: 0 });
}
console.log(await d.hook(`local t=SDCS_SHOW.tune t.q=${tilt} t.up=${up / 100} t.bow=${bow / 100} return "tilt ${tilt}, up ${up} cm, bow ${bow} cm"`));
process.exit(0);
