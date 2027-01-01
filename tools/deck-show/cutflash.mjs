// node cutflash.mjs: launch lights and back to recovery, three times: does the lens flash green each time?
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
for (let n = 1; n <= 3; n++) {
  await s.lights(1); await nap(6000);
  await s.note(`FLASH ${n}: recovery lights on NOW`, 6); await nap(1000);
  await s.lights(2); await nap(9000);
}
process.exit(0);
