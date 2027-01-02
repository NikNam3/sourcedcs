// node bartilt4.mjs (measuring, no correction, tyre as mark): our CAM tow bar on its hidden carrier, the CARRIER told with 11 degrees of tilt (showtilt.dll), moved back and up so the bar stays in place. 45 s, then removed.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
import { rig } from './features/machines.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
const Q = Number(process.argv[2] ?? 6), q = Q * Math.PI / 180; // carrier pitch in degrees, negative lifts the stern end
const XW = -0.05; // the wheels, m ahead of the carrier (measured with a tyre: 5 cm off the bar's own centre, toward the stern)
const clear = () => s.mission('local m=StaticObject.getByName("SHOW-tl-mark") if m then m:destroy() end local o=StaticObject.getByName("SHOW-tl-load") if o then o:destroy() end local g=Group.getByName("SHOW-tl") if g then g:destroy() end return net.lua2json({})');
if (String(await s.hook('S.tl=S.tl or package.loadlib(lfs.writedir()..[[Scripts\\\\SourceGround\\\\showtilt.dll]],"luaopen_trial")() return tostring(S.tl and S.tl.tell ~= nil)')) !== 'true') throw new Error('showtilt.dll is not there');
try {
  const bar = await rig(s, 'tl', { type: 'CAM_TOW_Bar01', shape: 'CAM_TOW_Bar01', category: 'ADEquipment' }, [-40, 10], { base: 'Soldier M4', deg: 180 });
  const H = bar.lower;
  // the carrier faces the bow, its load the stern: nose DOWN lifts the load's +x (2.49 m) end; that swings the load H sin q forward and H (1 - cos q) down, both taken back
  await s.hook(`S.dbare=S.dbare or S.d local T=S.tl S.d=setmetatable({tell=function(id,i,f,y,r,h,vx,vy,vz,now) if id==${bar.id} then return T.tell(id,i,f+${(H * Math.sin(q)).toFixed(3)},y+0.05,r,h,vx,vy,vz,now,${Q}) end return S.dbare.tell(id,i,f,y,r,h,vx,vy,vz,now) end},{__index=S.dbare}) return "tilted"`);
  await s.mission('local u for _,g in ipairs(coalition.getGroups(2)) do for _,x in ipairs(g:getUnits()) do if x:getTypeName()=="CVN_72" then u=u or x end end end local p=u:getPosition() coalition.addStaticObject(u:getCountry(),{name="SHOW-tl-mark",type="White_Tyre",shape_name="H-tyre_W",category="Fortifications",x=p.p.x+p.x.x*-40.05+p.z.x*4,y=p.p.z+p.x.z*-40.05+p.z.z*4,heading=0,linkUnit=u:getID(),linkOffset=true,offsets={x=-40.05,y=4,angle=0}}) return net.lua2json({})');
  await s.drive('tl', bar, [[-40, 4], [-40, 4]], { speed: 0 });
  await s.note('TOW BAR aft of amidships: where are the WHEELS compared with the tyre: bow or stern of it, and how high?', 90); await nap(90000);
  console.log('H', H, 'err', await s.hook('return tostring(S.err)'));
} finally {
  await s.hook('S.movers.tl=nil if S.dbare then S.d=S.dbare end return "ok"'); await clear(); await s.note('Tow bar removed', 8);
}
process.exit(0);
