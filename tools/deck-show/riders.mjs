// node riders.mjs: the same four things as row.mjs, each riding on a hidden truck that stands, 7 m apart, until `node show.mjs clear`.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [-70, -14], jet: 'CRCDECK-CVN72-310' });
const things = [['Cargo06', 'ERO_MD1_TowBar', 'Fortifications'], ['AS32-31A', 'ERO_MD1_TowBar', 'ADEquipment'], ['Cargo06', 'ERO_MHU-141', 'Fortifications']];
for (const [i, [type, shape, category]] of things.entries()) {
  const t = await s.vehicle(`rider-${i}`, 'P20_drivable', s.spot(i * 7, 0));
  await nap(1200);
  console.log(type, JSON.stringify(await s.rider(`rider-${i}-load`, t, { type, shape, category })));
}
await s.note('Three trucks from aft. 1 and 2: tow bar model, 3: trailer model', 60);
process.exit(0);
