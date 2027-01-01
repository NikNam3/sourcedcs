// node row.mjs: the mods' objects standing on the deck by themselves (no vehicle), 4 m apart, until `node show.mjs clear`.
import { connect } from './dcs.mjs';
import { openStage } from './stage.mjs';
const s = await openStage(connect(), { at: [-48, -14], jet: 'CRCDECK-CVN72-310' });
const things = [['ERO_MD1_TowBar', null], ['ERO_MHU-141', null], ['VPC-NATO-AIM-9M CART', null], ['Cargo06', 'M92_Cargo06']];
for (const [i, [type, shape]] of things.entries()) console.log(type, JSON.stringify(await s.object(`row-${i}`, s.spot(i * 4, 0), { type, shape, category: 'Fortifications' })));
await s.note('Four things on the deck, aft to forward:\n1 tow bar, 2 empty trailer, 3 Sidewinder cart, 4 weapon boxes', 40);
process.exit(0);
