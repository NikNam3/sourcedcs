// node lenshold.mjs: the recovery lights mode is sent again ten times a second for 15 s: does the lens stay lit with nothing inbound?
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
await s.lights(0); await nap(2000);
await s.note('Lens: from NOW the recovery mode is resent for 15 seconds', 15);
let n = 0; for (const end = Date.now() + 15000; Date.now() < end; n++) { await s.lights(2); await nap(100); }
console.log('sent', n);
await s.note('Resending stopped', 8);
process.exit(0);
