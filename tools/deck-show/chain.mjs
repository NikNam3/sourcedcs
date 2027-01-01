// node chain.mjs: a quarter circle to the right as five short legs of 18 degrees each. Run A: each leg when he stands. Run B: the next before he stands.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
import { some } from './features/people.mjs';
const LEG = 0.1;
const s = await openStage(connect(), { at: [-48, -14], jet: 'CRCDECK-CVN72-310' });
const [m] = await some(s, 1);
const points = [[0, 2]];
for (let k = 1; k <= 5; k++) { const a = (18 * k * Math.PI) / 180, [f, r] = points.at(-1); points.push([f + LEG * Math.cos(a), r + LEG * Math.sin(a)]); }
const where = async () => (await s.men())[m.k];
for (const [name, gap] of [['A: five 10 cm orders, quickly (every 0.25 s)', 250], ['B: five 10 cm orders, slowly (every 1.5 s)', 1500]]) {
  await s.note('(walking into position: not counted)', 8); await s.walk(m.k, s.spot(-3, 2), 0); await nap(11000); await s.walk(m.k, s.spot(0, 2), 0); await nap(9000);
  await s.note(`NOW run ${name}`, 12);
  for (let k = 1; k <= 5; k++) { await s.walk(m.k, s.spot(...points[k]), 18 * k); await nap(gap); }
  await nap(6000);
}
process.exit(0);
