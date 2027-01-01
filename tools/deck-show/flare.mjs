// node flare.mjs: an illumination bomb 250 m above the LSO pair.
import { connect } from './dcs.mjs';
import { openStage } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
console.log(await s.mission('local x,z=P(-111,-30) trigger.action.illuminationBomb({x=x,y=p.p.y+250,z=z},1000000) return net.lua2json({lit=true})'));
await s.note('FLARE over the port stern: the two men with boxes', 30);
process.exit(0);
