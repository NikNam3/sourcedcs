// node speakers3.mjs: loudspeaker names that climb inside DCS's own file system towards the mission's files.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
const L = 'l10n/default/sdcs_foul';
const names = [`../${L}`, `../../${L}`, `../../../${L}`, `/${L}`, `../../mission/${L}`, `../../../mission/${L}`, `../../temp/mission/${L}`, `../../../temp/mission/${L}`, `../../${L}.ogg`, `../../../${L}.ogg`];
for (const [i, name] of names.entries()) {
  await s.note(`TRY ${i + 1} of ${names.length}`, 4); console.log(i + 1, name, await s.hook(`return S.x.say(${s.ids.obj},${JSON.stringify(name)})`));
  await nap(4000); await s.hook(`return S.x.hush(${s.ids.obj})`); await nap(500);
}
process.exit(0);
