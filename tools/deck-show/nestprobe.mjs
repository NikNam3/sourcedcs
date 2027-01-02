import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2] });
for (const [f, r] of [[-48, 26], [-52, 28], [-56, 30], [-60, 30], [-64, 34], [-50, 24]]) {
  const v = await s.vehicle('probe', 'Soldier M4', [f, r], 0); await nap(2000);
  const x = await s.rider('probe-load', v, { type: 'Cargo06', shape: 'M92_Cargo06', category: 'Fortifications' }); console.log(f, r, 'ride', x.ride?.toFixed(2));
  await s.hook('S.movers.probe=nil return "x"'); await s.mission('local o=StaticObject.getByName("SHOW-probe-load") if o then o:destroy() end local g=Group.getByName("SHOW-probe") if g then g:destroy() end return net.lua2json({})'); await nap(2500);
  if (x.ride > 5) break;
}
process.exit(0);
