// node carts.mjs: near row, five things carried by a hidden soldier; far row (8 m further aft), the carts driven as vehicles themselves. All roll 12 m forward and back three times.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
import { rig } from './features/machines.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
const homes = await s.men();
const RIDE = [['ERO_MHU-141', 'Fortifications'], ['ERO_MHU-141-AIM-9', 'Fortifications'], ['VPC-NATO-AIM-9M CART', 'Fortifications'], ['FORD150CART', 'Fortifications'], ['ammo_cargo', 'Cargos']];
const SELF = ['ERO_MHU-141-AIM-9', 'VPC-NATO-AIM-9M CART', 'FORD150CART'];
const drives = [];
for (const [i, [type, category]] of RIDE.entries()) {
  try { const v = await rig(s, `ride${i}`, { type, shape: null, category }, s.spot(0, i * 4), { base: 'Soldier M4' }); drives.push([`ride${i}`, v, 0, i * 4, {}]); console.log('ride', i, type, 'made'); }
  catch (e) { console.log('ride', i, type, 'FAILED', e.message); }
}
for (const [i, type] of SELF.entries()) {
  try { const v = await s.vehicle(`self${i}`, type, s.spot(-8, i * 4), 0); drives.push([`self${i}`, v, -8, i * 4, { lower: 0 }]); console.log('self', i, type, 'made'); }
  catch (e) { console.log('self', i, type, 'FAILED', e.message); }
}
await s.note('CARTS. Row toward the BOW: 5 things on hidden soldiers. Row 8 m AFT of it: 3 carts as vehicles.\nThey roll 12 m forward and back.', 40);
await nap(8000);
for (const [name, v, f, r, how] of drives) {
  const a = s.spot(f, r), b = s.spot(f + 12, r);
  try { await s.drive(name, v, [a, b, a, b, a, b, a], { speed: 1.2, ...how }); } catch (e) { console.log(name, 'drive FAILED', e.message); }
}
await nap(100000);
console.log(await s.hook('return "err "..tostring(S.err)'));
await s.clear(homes);
process.exit(0);
