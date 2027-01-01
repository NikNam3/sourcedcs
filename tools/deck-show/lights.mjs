// node lights.mjs <mode>: the ship's deck lights (-2 off, 0 navigation, 1 launch, 2 recovery, -1 auto).
import { connect } from './dcs.mjs';
import { openStage } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
const m = Number(process.argv[2]);
console.log('lights', m, await s.lights(m));
process.exit(0);
