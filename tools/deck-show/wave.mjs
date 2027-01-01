// node wave.mjs: the lens held lit by resending the recovery mode; 10 s as it is, 15 s with wave-off on, then all released.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
await s.hook('S.f8=S.f8 or package.loadlib(lfs.writedir()..[[Scripts\\SourceGround\\showwave.dll]],"luaopen_trial")() return tostring(S.f8 ~= nil)');
const station = (c, v) => s.hook(`return S.f8.station(${s.ids.obj},${c},${v})`);
const hold = async (seconds, extra) => { for (const end = Date.now() + seconds * 1000; Date.now() < end;) { await s.lights(2); if (extra) await extra(); await nap(100); } };
try {
  await s.lights(0); await nap(2000);
  await s.note('LENS: green flashing only, 10 seconds', 10); await hold(10);
  await s.note('WAVE OFF on now: look for RED', 15); console.log(await station(3, 1)); await hold(15, () => station(3, 1));
} finally {
  console.log(await station(3, 0.5), await station(1, 0));
  await s.note('Released', 5);
}
process.exit(0);
