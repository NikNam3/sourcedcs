// node speakers2.mjs: the ship's loudspeakers with names that climb from a player's Saved Games sound folder into the unpacked mission.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
let n = 0;
for (const temp of ['DCS', 'DCS.openbeta']) for (const up of [3, 4, 5]) for (const file of ['sdcs_foul', 'sdcs_v1']) {
  const name = `${'../'.repeat(up)}AppData/Local/Temp/${temp}/Mission/l10n/DEFAULT/${file}`;
  await s.note(`TRY ${++n} of 12`, 5); console.log(n, name, await s.hook(`return S.x.say(${s.ids.obj},${JSON.stringify(name)})`));
  await nap(5000); await s.hook(`return S.x.hush(${s.ids.obj})`); await nap(500);
}
process.exit(0);
