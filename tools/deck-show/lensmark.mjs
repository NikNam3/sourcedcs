// node lensmark.mjs: a crane at the port deck edge by the lens, then the three light states twice.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
import features from './features/ship.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
await s.object('post-lens', [-45, -27], { type: 'AS32-36A', category: 'ADEquipment', deg: 90 });
await s.note('CRANE at the port deck edge: the lens is just outboard of it. Look at it from astern. Recovery lights in 10 s', 10);
await nap(11000);
await s.lights(2);
await s.note('RECOVERY LIGHTS on. Look at the lens now: on or off before the sequence?', 12); await nap(14000);
const lens = features.find(x => x.id === 'S05');
await lens.run(s); await lens.run(s);
process.exit(0);
