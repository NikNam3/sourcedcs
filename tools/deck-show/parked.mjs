// node parked.mjs: a static Hornet at mid-deck, to see the stowed look of a parked jet.
import { connect } from './dcs.mjs';
import { openStage } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
console.log(JSON.stringify(await s.object('parked', s.spot(0, 0), { type: 'FA-18C_hornet', category: 'Planes', deg: 0 })));
await s.note('At mid-deck: a static Hornet. Chocks, tags, engine covers, wings folded?', 30);
process.exit(0);
