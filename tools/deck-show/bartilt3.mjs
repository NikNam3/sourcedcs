// node bartilt2.mjs: our CAM tow bar on its hidden carrier, the CARRIER told with 11 degrees of tilt (showtilt.dll), moved back and up so the bar stays in place. 45 s, then removed.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
import { rig } from './features/machines.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
const Q = Number(process.argv[2] ?? -11), q = Q * Math.PI / 180; // carrier pitch in degrees, negative lifts the stern end
const XW = -0.05; // the wheels, m ahead of the carrier (measured with a tyre: 5 cm off the bar's own centre, toward the stern)
const clear = () => s.mission('local o=StaticObject.getByName("SHOW-tl-load") if o then o:destroy() end local g=Group.getByName("SHOW-tl") if g then g:destroy() end return net.lua2json({})');
if (String(await s.hook('S.tl=S.tl or package.loadlib(lfs.writedir()..[[Scripts\\\\SourceGround\\\\showtilt.dll]],"luaopen_trial")() return tostring(S.tl and S.tl.tell ~= nil)')) !== 'true') throw new Error('showtilt.dll is not there');
try {
  const bar = await rig(s, 'tl', { type: 'CAM_TOW_Bar01', shape: 'CAM_TOW_Bar01', category: 'ADEquipment' }, [-40, 10], { base: 'Soldier M4', deg: 180 });
  const H = bar.lower;
  // the carrier faces the bow, its load the stern: nose DOWN lifts the load's +x (2.49 m) end; that swings the load H sin q forward and H (1 - cos q) down, both taken back
  await s.hook(`S.dbare=S.dbare or S.d local T=S.tl S.d=setmetatable({tell=function(id,i,f,y,r,h,vx,vy,vz,now) if id==${bar.id} then return T.tell(id,i,f+${(XW * (1 - Math.cos(q)) + H * Math.sin(q)).toFixed(3)},y+${(H * (1 - Math.cos(q)) - XW * Math.sin(q)).toFixed(3)},r,h,vx,vy,vz,now,${Q}) end return S.dbare.tell(id,i,f,y,r,h,vx,vy,vz,now) end},{__index=S.dbare}) return "tilted"`);
  await s.drive('tl', bar, [[-40, 4], [-40, 4]], { speed: 0 });
  await s.note('TOW BAR aft of amidships: which end is high, bow or stern? Are the wheels ON the deck?', 45); await nap(45000);
  console.log('H', H, 'err', await s.hook('return tostring(S.err)'));
} finally {
  await s.hook('S.movers.tl=nil if S.dbare then S.d=S.dbare end return "ok"'); await clear(); await s.note('Tow bar removed', 8);
}
process.exit(0);
