// node lift2.mjs: two identical trucks with a tug, one created over a weapon box (removed again), both driven 10 m forward and left side by side.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [-48, -14], jet: 'CRCDECK-CVN72-310' });
const rig = async (name, r, isStep) => {
  if (isStep) { await s.object(`${name}-step`, s.spot(0, r), { type: 'Cargo06', shape: 'M92_Cargo06', category: 'Fortifications' }); await nap(3000); }
  const t = await s.vehicle(name, 'P20_drivable', s.spot(0, r));
  await nap(3000);
  await s.rider(`${name}-load`, t, { type: 'AS32-31A', category: 'ADEquipment' });
  await nap(3000);
  if (isStep) { await s.mission(`local o=StaticObject.getByName("SHOW-${name}-step") if o then o:destroy() end return net.lua2json({})`); await nap(2000); }
  await s.drive(name, t, [s.spot(0, r), s.spot(10, r)], { speed: 1.5 });
};
await rig('plain', 0, false);
await rig('raised', 7, true);
await s.note('Two tugs side by side: left one normal, right one created over a box. Is one higher?', 60);
await nap(9000);
process.exit(0);
