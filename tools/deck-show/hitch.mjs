// The tug alone to a clear place, port of the bar, and a white tyre where its bar is taken to be mounted: 1.63 m from its middle, on its jet side.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const AT = [-100, -14], MOUNT = 1.63;
const s = await openStage(connect(), { at: [-48, -14], jet: 'CRCDECK-CVN72-310' });
console.log(await s.hook(`local m=S.movers.tractor if not m or not m.at then return "no tug standing" end m.isTow,m.face,m.speed,m.path,m.s=nil,math.pi,2,{{m.at[1],m.at[2]},{${AT}}},0 return "tug going"`));
await nap(10000);
console.log(JSON.stringify(await s.object('mount', [AT[0] - MOUNT, AT[1]], { type: 'White_Tyre', shape: 'H-tyre_W', category: 'Fortifications' })));
process.exit(0);
