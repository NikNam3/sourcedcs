// node go.mjs: the tractor of T01 again: its square, then to the test jet's nose, where it stays until `node show.mjs clear`.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [-48, 6], jet: 'CRCDECK-CVN72-310' });
const j = await s.jet(), h = (j.h * Math.PI) / 180;
const nose = [j.f + 8.6 * Math.cos(h), j.r + 8.6 * Math.sin(h)];
const t = await s.vehicle('tractor', 'P20_drivable', s.spot());
await nap(1200);
await s.rider('tractor-load', t, { type: 'AS32-31A', category: 'ADEquipment' });
await s.drive('tractor', t, [s.spot(), s.spot(12, 0), s.spot(12, 8), s.spot(0, 8), s.spot(), nose]);
await s.note('Tractor: a square, then to the nose of Hornet 310', 15);
console.log('on its way to', nose.map(v => v.toFixed(1)).join(' '));
process.exit(0);
