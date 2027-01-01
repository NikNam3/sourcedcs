import { connect } from './dcs.mjs';
import { openStage } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2] });
for (let c = 0; c < 4; c++) await s.hook(`return S.d.crew(${s.ids.obj},${c},1)`);
console.log('catapult crews on');
process.exit(0);
