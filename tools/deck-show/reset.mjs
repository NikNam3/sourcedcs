// node reset.mjs: every single lamp of S02 off again, lights back to automatic (after a step was cut short).
import { connect } from './dcs.mjs';
import { openStage } from './stage.mjs';
const s = await openStage(connect(), { at: [-48, 6], jet: 'CRCDECK-CVN72-310' });
for (const a of [149, 790, 791, 792, 793, 794, 795, 796, 799, 801, 307, 308, 309, 310, 69, 797, 150]) await s.hook(`return S.d["do"](${s.ids.obj},0,${a},0)`);
console.log('lights', await s.lights(-1));
process.exit(0);
