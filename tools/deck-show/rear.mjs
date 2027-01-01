// node rear.mjs [metres]: the tug alone, turned around (its front forward, away from where the jet would be), a white tyre where its rear mount is taken to be.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const MOUNT = Number(process.argv[2] ?? 1.63), AT = [-100, -14];
const s = await openStage(connect(), { at: [-48, -14], jet: 'CRCDECK-CVN72-310' });
const got = await s.mission('local w=Unit.getByName("SHOW-tractor-1") local o=StaticObject.getByName("SHOW-tractor-load") if not (w and o) then return net.lua2json({}) end return net.lua2json({id=w.id_, ride=o:getPoint().y-w:getPoint().y})');
if (!got.id) throw new Error('no tug standing');
await s.mission('for _,o in ipairs(coalition.getStaticObjects(2)) do if o:getName():find("^SHOW%-axle") then o:destroy() end end return net.lua2json({})');
await s.hook(`local m=S.movers.tractor local from=m and m.at or {${AT}} S.drive("tractor",{id=${got.id},lower=${got.ride.toFixed(2)},path={{from[1],from[2]},{${AT}}},speed=3,face=0}) return "coming"`);
await nap(12000);
console.log(JSON.stringify(await s.object('mount', [AT[0] - MOUNT, AT[1]], { type: 'White_Tyre', shape: 'H-tyre_W', category: 'Fortifications' })));
process.exit(0);
