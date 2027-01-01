// node speakers.mjs: DCS's own announcement, then our four tries, from the ship's loudspeakers.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
const say = n => s.hook(`return S.x.say(${s.ids.obj},${JSON.stringify(n)})`);
await s.note('CHECK: DCS announcement, APU start time', 12); console.log(await say('Effects/LoudspeakerMessages/LaunchOps_APU_StartTime')); await nap(15000); await s.hook(`return S.x.hush(${s.ids.obj})`);
for (const [word, name] of [['1: Foul deck', 'l10n/DEFAULT/sdcs_v1'], ['2: Land aircraft', 'sdcs_v2'], ['3: Launch aircraft', 'Effects/sdcs_v3'], ['4: Recovery in fifteen minutes', 'sdcs_v4']]) {
  await s.note(`TRY ${word}`, 9); console.log(word, await say(name)); await nap(10000); await s.hook(`return S.x.hush(${s.ids.obj})`);
}
process.exit(0);
