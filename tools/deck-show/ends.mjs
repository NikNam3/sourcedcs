// The bar alone to a clear place, lying along the ship, with a white tyre at each end of DCS's outline of it (2.49 m aft of its middle, 1.72 m forward).
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const AT = [-100, -8];
const s = await openStage(connect(), { at: [-48, -14], jet: 'CRCDECK-CVN72-310' });
console.log(await s.hook(`local m=S.movers.bar if not m or not m.at then return "no bar standing" end m.isTow,m.face,m.speed,m.path,m.s=nil,math.pi,2,{{m.at[1],m.at[2]},{${AT}}},0 return "bar going"`));
await nap(9000);
for (const [n, f] of [['end-aft', AT[0] - 2.39], ['end-fwd', AT[0] + 1.62]]) console.log(n, JSON.stringify(await s.object(n, [f, AT[1]], { type: 'White_Tyre', shape: 'H-tyre_W', category: 'Fortifications' })));
process.exit(0);
