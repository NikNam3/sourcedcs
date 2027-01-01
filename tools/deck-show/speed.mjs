import { connect } from './dcs.mjs';
import { openStage } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
console.log(await s.mission(`local v=u:getVelocity() return net.lua2json({metresPerSecond=math.sqrt(v.x*v.x+v.z*v.z)})`));
process.exit(0);
