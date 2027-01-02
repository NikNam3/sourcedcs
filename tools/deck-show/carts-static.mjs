// node carts-static.mjs [off]: launch lights; the mod weapon carts standing on deck; two static bomb loads rolling on hidden trucks. Stays until `off`.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
import { rig } from './features/machines.mjs';
const d = connect(), off = process.argv[2] === 'off';
const lights = async mode => (await openStage(d, { at: [0, -2] })).lights(mode);
const CARTS = ['ERO_MHU-141-AIM-9', 'ERO_MHU-141-AIM-120', 'ERO_MHU-141-Mk83', 'VPC-NATO-AIM-9M CART', 'VPC-NATO-AGM-88 CART', 'VPC-NATO-GBU-31 CART'];
const LOADS = ['m117_cargo', 'ammo_cargo'];
if (off) {
  await d.mission(`for i=0,${CARTS.length - 1} do local o=StaticObject.getByName("SHOW-cs-"..i) if o then o:destroy() end end for i=0,${LOADS.length - 1} do local o=StaticObject.getByName("SHOW-cr"..i.."-load") if o then o:destroy() end local g=Group.getByName("SHOW-cr"..i) if g then g:destroy() end end return net.lua2json({})`);
  await d.hook(`for i=0,${LOADS.length - 1} do SDCS_SHOW.movers["cr"..i]=nil end return "off"`);
  console.log('lights auto', await lights(-1));
  process.exit(0);
}
const s = await openStage(d, { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
console.log('lights launch', await lights(1));
for (const [i, type] of CARTS.entries()) console.log(type, await s.object(`cs-${i}`, s.spot(-8, -i * 4), { type, shape: null, category: 'Fortifications' }));
for (const [i, type] of LOADS.entries()) {
  const v = await rig(s, `cr${i}`, { type, shape: null, category: 'Cargos' }, s.spot(4, -4 - i * 8));
  const a = s.spot(4, -4 - i * 8), b = s.spot(16, -4 - i * 8);
  await s.drive(`cr${i}`, v, [a, ...Array(20).fill([b, a]).flat()], { speed: 1 });
}
await s.note('WEAPON CARTS standing amidships, port of the island; two bomb loads rolling just ahead of them. Launch lights on.', 30);
process.exit(0);
