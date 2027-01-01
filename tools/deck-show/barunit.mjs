// node barunit.mjs: the tow bar as a ground unit of its own, told to players like the hidden truck, but on deck height.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [-48, -14], jet: 'CRCDECK-CVN72-310' });
await s.note('Tow bar as its own vehicle, behind you to port: drives 15 m and back, twice', 20);
const bar = await s.vehicle('bar', 'ERO_MD1_TowBar', s.spot(), 0, 0);
await nap(8000);
await s.drive('bar', bar, [s.spot(), s.spot(15, 0), s.spot(), s.spot(15, 0), s.spot()], { speed: 1.5, lower: 0 });
for (let i = 0; i < 5; i++) { await nap(8000); console.log(await s.hook(`return "server has it at "..tostring(S.d.carat(${bar.id})).." err "..tostring(S.err)`)); }
process.exit(0);
