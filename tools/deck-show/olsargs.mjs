// node olsargs.mjs: the lens's own model arguments (CVN-72: CutLightsArg 404, DatumAndWaveOffLightsArg 405, MeatBallArg 151), one at a time.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
const arg = (a, v) => s.hook(`return S.d["do"](${s.ids.obj},0,${a},${v})`);
await s.object('post-lens', [-45, -27], { type: 'AS32-36A', category: 'ADEquipment', deg: 90 });
await s.lights(2); await s.note('Watch the LENS. Each step is named, 8 seconds each', 8); await nap(9000);
for (const [word, a, values] of [['1: CUT lights (404)', 404, [1]], ['2: DATUM / WAVE OFF (405), value 1', 405, [1]], ['3: 405, value 0.5', 405, [0.5]], ['4: MEATBALL (151) moving', 151, [0.1, 0.5, 0.9]]]) {
  await s.note(word, 8);
  for (let t = 0; t < 8000; t += 400) { console.log(a, await arg(a, values[Math.floor(t / 2700) % values.length])); await nap(400); }
  await arg(a, 0); await nap(3000);
}
await s.note('END', 5);
process.exit(0);
