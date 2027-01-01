// node lift.mjs: does a load created over an object keep the extra height after the object is gone and the truck has driven off?
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [-48, -14], jet: 'CRCDECK-CVN72-310' });
const ride = () => s.mission('local w=Unit.getByName("SHOW-l-1") local o=StaticObject.getByName("SHOW-l-load") if not (w and o) then return "gone" end return string.format("load %.2f m above the truck, load at %.2f, truck at %.2f", o:getPoint().y-w:getPoint().y, o:getPoint().y, w:getPoint().y)');
await s.object('l-step', s.spot(), { type: 'Cargo06', shape: 'M92_Cargo06', category: 'Fortifications' });
await nap(2000);
const t = await s.vehicle('l', 'P20_drivable', s.spot());
await nap(1500);
await s.rider('l-load', t, { type: 'AS32-31A', category: 'ADEquipment' });
await nap(1500);
console.log('over the box     ', await ride());
await s.mission('local o=StaticObject.getByName("SHOW-l-step") if o then o:destroy() end return net.lua2json({})');
await nap(2000);
console.log('box removed      ', await ride());
await s.drive('l', t, [s.spot(), s.spot(10, 0)], { speed: 1.5 });
await nap(11000);
console.log('driven 10 m away ', await ride());
process.exit(0);
