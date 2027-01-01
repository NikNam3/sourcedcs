// node cam.mjs: the Civil Aircraft Mod's tow bar, one standing on the deck and one on a hidden truck that drives 12 m and back, twice.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [-48, -14], jet: 'CRCDECK-CVN72-310' });
const thing = { type: 'CAM_TOW_Bar01', shape: 'CAM_TOW_Bar01', category: 'ADEquipment' };
console.log('on deck', JSON.stringify(await s.object('cam-deck', s.spot(0, -6), thing)));
const t = await s.vehicle('cam', 'P20_drivable', s.spot());
await nap(1200);
console.log('on truck', JSON.stringify(await s.rider('cam-load', t, thing)));
await s.note('Civil Aircraft Mod tow bar: one lies on the deck, one should ride a truck that drives', 30);
await nap(6000);
await s.drive('cam', t, [s.spot(), s.spot(12, 0), s.spot(), s.spot(12, 0), s.spot()], { speed: 1.5 });
await nap(36000);
process.exit(0);
