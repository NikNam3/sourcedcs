// node swap.mjs: a static Hornet stands on the spot where DCS parks the AI one; after 30 s the static is taken away and a real AI jet (empty tanks, start order) takes its place.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
const destroy = lua => s.mission(`${lua} return net.lua2json({})`);
await destroy('local g=Group.getByName("CRCDECK-CVN72-310") if g then g:destroy() end local o=StaticObject.getByName("SHOW-parked") if o then o:destroy() end');
await s.object('parked', [-11, 34], { type: 'FA-18C_hornet', category: 'Planes', deg: -90 });
await s.note('Island side: a STATIC Hornet. In 30 seconds it is swapped for a real one', 28);
await nap(30000);
await s.note('SWAP NOW', 8);
await destroy('StaticObject.getByName("SHOW-parked"):destroy()');
await import('./spawnjet.mjs');
