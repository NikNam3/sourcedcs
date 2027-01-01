// node probe-nest.mjs: how high does a load sit over its carrier at places on the island? One pair at a time, removed again.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2] });
const got = [];
for (const f of [-64, -56, -48, -40, -32, -24]) for (const r of [24, 28, 32, 36]) {
  const v = await s.vehicle('probe', 'Soldier M4', [f, r]);
  await nap(1500);
  const made = await s.rider('probe-load', v, { type: 'Cargo06', shape: 'M92_Cargo06', category: 'Fortifications' });
  got.push([f, r, made.ride ?? 0]); console.log("spot", f, r, "load over soldier", (made.ride ?? 0).toFixed(2));
  await s.hook('S.movers.probe=nil return "dropped"');
  await s.mission('local o=StaticObject.getByName("SHOW-probe-load") if o then o:destroy() end local g=Group.getByName("SHOW-probe") if g then g:destroy() end return net.lua2json({})');
  await nap(500);
}
console.log(got.sort((a, b) => b[2] - a[2]).map(([f, r, h]) => `${f},${r}: ${h.toFixed(1)}`).join(' | '));
process.exit(0);
