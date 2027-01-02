// node carts2.mjs: the two Sidewinder carts as vehicles of their own; a countdown, then they roll 10 m forward and back for about two minutes.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
const homes = await s.men();
try {
  const carts = [];
  for (const [i, type] of ['ERO_MHU-141-AIM-9', 'VPC-NATO-AIM-9M CART'].entries()) carts.push([`self${i}`, await s.vehicle(`self${i}`, type, s.spot(-8, i * 5), 0), i * 5]);
  await s.note('TWO SIDEWINDER CARTS, amidships by the island. They start rolling in 15 seconds.', 14); await nap(12000);
  for (const n of [3, 2, 1]) { await s.note(`${n}`, 1); await nap(1000); }
  await s.note('ROLLING NOW: do they move? smooth? level on the deck?', 100);
  for (const [name, v, r] of carts) { const a = s.spot(-8, r), b = s.spot(2, r); await s.drive(name, v, [a, b, a, b, a, b, a, b, a, b, a, b, a], { speed: 1, lower: 0 }); }
  await nap(110000);
} finally { await s.clear(homes); }
process.exit(0);
