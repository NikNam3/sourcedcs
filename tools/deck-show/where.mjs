import { connect } from './dcs.mjs';
import { openStage } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
console.log((await s.men()).filter(m => m.name.startsWith('yellow')).map(m => `${m.k} ${m.name} f ${m.f} r ${m.r}`).join(' | '));
process.exit(0);
