// node bartilt.mjs: a tow bar as its own vehicle aft of amidships, told with 11 degrees of tilt (2.49 m end up, about 0.8 m) through showtilt.dll. 45 s, then removed.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
const loaded = await s.hook('S.tl=S.tl or package.loadlib(lfs.writedir()..[[Scripts\\\\SourceGround\\\\showtilt.dll]],"luaopen_trial")() return tostring(S.tl and S.tl.tell ~= nil)');
if (String(loaded) !== 'true') throw new Error('showtilt.dll is not there');
try {
  await s.note('A TOW BAR aft of amidships: is one end LIFTED off the deck?', 40);
  const bar = await s.vehicle('tilt', 'ERO_MD1_TowBar', [-40, 4], 0, 0);
  await s.hook(`S.dbare=S.dbare or S.d local T=S.tl S.d=setmetatable({tell=function(id,i,f,y,r,h,vx,vy,vz,now) if id==${bar.id} then return T.tell(id,i,f,y+0.31,r,h,vx,vy,vz,now,11) end return S.dbare.tell(id,i,f,y,r,h,vx,vy,vz,now) end},{__index=S.dbare}) return "tilted"`);
  await nap(3000);
  await s.drive('tilt', bar, [[-40, 4], [-40, 4]], { speed: 0, lower: 0 });
  await nap(42000);
  console.log('err', await s.hook('return tostring(S.err)'));
} finally {
  await s.hook('S.movers.tilt=nil if S.dbare then S.d=S.dbare end return "ok"');
  await s.mission('local g=Group.getByName("SHOW-tilt") if g then g:destroy() end return net.lua2json({})'); await s.note('Tow bar removed', 8);
}
process.exit(0);
