// node truck.mjs <type>: a vehicle on the hidden carrier drives a square in front of the pilot's nose, three times, and stays.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
import { rig } from './features/machines.mjs';
const s = await openStage(connect(), { at: [-17, 6], jet: 'CRCDECK-CVN72-310' });
const type = process.argv[2] ?? 'AS32-p25';
await s.lights(1);
const t = await rig(s, 'veh', { type, category: 'ADEquipment' }, s.spot());
await s.note('The vehicle is there, ahead of your nose. It starts to drive.', 10); await nap(6000);
const points = [s.spot(0, 0), s.spot(12, 0), s.spot(12, 8), s.spot(0, 8), s.spot(0, 0)];
for (let i = 0; i < 3; i++) { await s.drive('veh', t, points); await nap(24000); }
console.log('still there:', await s.hook('return tostring(S.movers.veh ~= nil)'));
process.exit(0);
