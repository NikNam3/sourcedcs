// node probe-water.mjs: a soldier made in the sea beside the ship (and under her), a load put on him: where does each end up?
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2] });
const drop = () => s.mission('local o=StaticObject.getByName("SHOW-probe-load") if o then o:destroy() end local g=Group.getByName("SHOW-probe") if g then g:destroy() end return net.lua2json({})');
await s.hook('S.movers.probe=nil return "dropped"'); await drop();
for (const [word, f, r] of [['water, 60 m to starboard', -20, 60], ['water, 80 m to port', -20, -80], ['water, astern', -250, 0]]) {
  const v = await s.vehicle('probe', 'Soldier M4', [f, r]);
  await nap(1500);
  await s.hook('S.movers.probe=nil return "left alone"'); await nap(1000);
  const made = await s.rider('probe-load', v, { type: 'Cargo06', shape: 'M92_Cargo06', category: 'Fortifications' });
  const y = await s.mission('local w=Unit.getByName("SHOW-probe-1") local o=StaticObject.getByName("SHOW-probe-load") return net.lua2json({man=w and w:getPoint().y, load=o and o:getPoint().y, sea=u:getPoint().y})');
  console.log(word, JSON.stringify({ ...y, ride: made.ride }));
  await drop(); await nap(1000);
}
process.exit(0);
