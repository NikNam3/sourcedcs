// node cartshape.mjs [off]: three objects that ride hidden trucks, each told to be drawn with a cart's model. Rolls until `off`.
import { connect } from './dcs.mjs';
import { openStage } from './stage.mjs';
import { rig } from './features/machines.mjs';
const d = connect();
const LOADS = [['ammo_cargo', 'Cargos', 'VPC-NATO-AIM-9M CART'], ['Cargo06', 'Fortifications', 'VPC-NATO-AGM-88 CART'], ['CAM_TOW_Bar01', 'ADEquipment', 'VPC-NATO-GBU-31 CART']];
if (process.argv[2] === 'off') {
  await d.mission(`for i=0,2 do local o=StaticObject.getByName("SHOW-sh"..i.."-load") if o then o:destroy() end local g=Group.getByName("SHOW-sh"..i) if g then g:destroy() end end return net.lua2json({})`);
  await d.hook('for i=0,2 do SDCS_SHOW.movers["sh"..i]=nil end return "off"');
  process.exit(0);
}
const s = await openStage(d, { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
for (const [i, [type, category, shape]] of LOADS.entries()) {
  const a = s.spot(-6, -4 - i * 7), b = s.spot(8, -4 - i * 7);
  const v = await rig(s, `sh${i}`, { type, shape, category }, a);
  await s.drive(`sh${i}`, v, [a, ...Array(30).fill([b, a]).flat()], { speed: 1 });
}
await s.note('THREE ROLLING OBJECTS amidships, port of the island. Do any look like weapon carts?', 30);
process.exit(0);
