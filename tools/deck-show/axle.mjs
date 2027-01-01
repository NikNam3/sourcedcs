// node axle.mjs [jetEndAxle] [farAxle]: the tug alone, facing aft, with a white tyre on both sides beside where each axle is taken to be
// (metres from the tug's middle, towards the jet end and away from it).
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const [near = 0.9, far = 0.9] = process.argv.slice(2).map(Number);
const AT = [-100, -14], OUT = 0.75; // the jet end is aft
const s = await openStage(connect(), { at: [-48, -14], jet: 'CRCDECK-CVN72-310' });
const got = await s.mission('local w=Unit.getByName("SHOW-tractor-1") local o=StaticObject.getByName("SHOW-tractor-load") if not (w and o) then return net.lua2json({}) end return net.lua2json({id=w.id_, ride=o:getPoint().y-w:getPoint().y})');
if (!got.id) throw new Error('no tug standing');
await s.mission('for _,n in ipairs({"mark","end-aft","end-fwd","mount"}) do local o=StaticObject.getByName("SHOW-"..n) if o then o:destroy() end end return net.lua2json({})');
await s.hook(`local m=S.movers.tractor local from=m and m.at or {${AT}} S.drive("tractor",{id=${got.id},lower=${got.ride.toFixed(2)},path={{from[1],from[2]},{${AT}}},speed=3,face=math.pi}) return "coming"`);
await nap(10000);
for (const [n, f] of [['axle-jet', AT[0] - near], ['axle-far', AT[0] + far]]) for (const [side, r] of [['l', AT[1] - OUT], ['r', AT[1] + OUT]])
  console.log(n, side, JSON.stringify(await s.object(`${n}-${side}`, [f, r], { type: 'White_Tyre', shape: 'H-tyre_W', category: 'Fortifications' })));
process.exit(0);
