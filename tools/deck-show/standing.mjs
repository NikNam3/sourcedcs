// node standing.mjs: the crash crane and a start cart, standing at mid-deck; they stay.
import { connect } from './dcs.mjs';
import { openStage } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
await s.lights(1);
console.log(JSON.stringify(await s.object('crane', s.spot(0, 0), { type: 'AS32-36A', category: 'ADEquipment', deg: 90 })));
console.log(JSON.stringify(await s.object('startcart', s.spot(12, 0), { type: 'AM32a-60_02', shape: 'M92_AM32a-60_02', category: 'Fortifications', deg: 90 })));
await s.note('Standing at mid-deck: the crash crane, and 12 m toward the bow a start cart', 30);
process.exit(0);
