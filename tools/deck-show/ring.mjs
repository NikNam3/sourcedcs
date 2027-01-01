// read only: where the four picked men are, and where their crates are
import { connect } from './dcs.mjs';
import { openStage } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
console.log(JSON.stringify((await s.men()).slice(-4)));
process.exit(0);
