// node nose.mjs <barMetres> [tugMetres]: the bar (and the tug) roll up to the test jet's nose and stand there; distances are from the jet's middle. To calibrate by eye.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const [barAt, tugAt] = process.argv.slice(2).map(Number);
const s = await openStage(connect(), { at: [-48, -14], jet: 'CRCDECK-CVN72-310' });
const j = await s.jet(), h = (j.h * Math.PI) / 180;
const ahead = m => [j.f + m * Math.cos(h) - 0.13 * Math.sin(h), j.r + m * Math.sin(h) + 0.13 * Math.cos(h)];
const roll = async (name, thing, to) => {
  const t = await s.vehicle(name, 'P20_drivable', [-48, 26], j.h + 180); // beside the island: see features/machines.mjs NEST
  await nap(2000);
  await s.rider(`${name}-load`, t, thing);
  await s.drive(name, t, [ahead(to + 12), ahead(to)], { speed: 2 });
};
await roll('bar', { type: 'CAM_TOW_Bar01', shape: 'CAM_TOW_Bar01', category: 'ADEquipment' }, barAt);
if (tugAt) await roll('tractor', { type: 'AS32-31A', category: 'ADEquipment' }, tugAt);
await nap(8000);
console.log('bar at', barAt, tugAt ? `tug at ${tugAt}` : '');
process.exit(0);
