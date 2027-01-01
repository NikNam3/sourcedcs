// node turn.mjs: one crewman at the test place turns on the spot: he is given the same place with a new heading.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
import { some } from './features/people.mjs';
const s = await openStage(connect(), { at: [-48, -14], jet: 'CRCDECK-CVN72-310' });
const [m] = await some(s, 1);
await s.walk(m.k, s.spot(), 0);
await s.note('He walks to the place and faces the BOW. Watch for the turns that follow.', 30);
await nap(25000);
// one turn of each size: he comes walking toward the bow, stands, then sets off 3 m at that angle to the right
for (const deg of [20, 45, 90, 135]) {
  await s.note(`(getting ready for ${deg} degrees: not counted)`, 8); await s.walk(m.k, s.spot(-3, 2), 0); await nap(11000); await s.walk(m.k, s.spot(0, 2), 0); await nap(9000);
  const a = (deg * Math.PI) / 180;
  await s.note(`NOW: a ${deg} degree turn. Flash?`, 9); await s.walk(m.k, s.spot(3 * Math.cos(a), 2 + 3 * Math.sin(a)), deg); await nap(10000);
}
process.exit(0);
