// node tyre.mjs <name> <f> <r>: one white tyre to that place of the ship.
import { connect } from './dcs.mjs';
import { openStage } from './stage.mjs';
const [name, f, r] = process.argv.slice(2);
const s = await openStage(connect(), { at: [-48, -14], jet: 'CRCDECK-CVN72-310' });
console.log(JSON.stringify(await s.object(name, [Number(f), Number(r)], { type: 'White_Tyre', shape: 'H-tyre_W', category: 'Fortifications' })));
process.exit(0);
