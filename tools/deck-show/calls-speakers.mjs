// node calls-speakers.mjs: our deck calls from the ship's loudspeakers, then the first one again.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
import { CALLS } from './features/words.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
for (const id of ['foul', 'land', 'recovery', 'start', 'launch', 'turn', 'pump', 'stuff', 'foul']) {
  await s.note(`SPEAKERS: ${CALLS[id]}`, 8); console.log(id, await s.hook(`return S.x.say(${s.ids.obj},"../../mission/l10n/default/sdcs_${id}")`));
  await nap(9000);
}
process.exit(0);
