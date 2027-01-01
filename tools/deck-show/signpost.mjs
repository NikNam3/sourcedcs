// node signpost.mjs: a crane 8 m from each of the two pairs aft, so that the human finds them.
import { connect } from './dcs.mjs';
import { openStage } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
for (const [name, at] of [['post-lso', [-111, -21]], ['post-wire', [-70, 10]]]) console.log(JSON.stringify(await s.object(name, at, { type: 'AS32-36A', category: 'ADEquipment', deg: 90 })));
await s.note('Two cranes aft: look at the two men 8 m beside each one', 30);
process.exit(0);
