// node runlook.mjs: a crewman walks a long straight leg along the deck; on the way the players' DCS is told to play the move animation at running speed, three times.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
import { rig } from './features/machines.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
console.log(await s.hook('S.f4=S.f4 or package.loadlib(lfs.writedir()..[[Scripts\\SourceGround\\showrun.dll]],"luaopen_trial")() return tostring(S.f4 ~= nil)'));
const from = [-20, 0], to = [30, 0], dist = (a, b) => Math.hypot(a.f - b[0], a.r - b[1]);
const men = await s.men(), pool = men.filter(m => m.name.startsWith('yellow'));
const m = pool.sort((x, y) => dist(x, from) - dist(y, from))[0];
const at = async () => (await s.men())[m.k];
// the white crate above him, by which the human finds him
const crate = await rig(s, `over${m.k}`, { type: 'Cargo06', shape: 'M92_Cargo06', category: 'Fortifications' }, [m.f, m.r]);
await s.hook(`S.over("over${m.k}",{id=${crate.id},man=${m.k},ship=${s.ids.obj},lower=${((crate.lower ?? 2.48) - 3).toFixed(2)}}) return "marked"`);
const call = go => s.hook(`return S.f4.runlook(${s.ids.obj},${m.k},3.81,${go})`);
try {
  for (let c = 0; c < 4; c++) { await s.hook(`return S.d.assign(${s.ids.obj},${c},0,1)`); await s.hook(`return S.d.crew(${s.ids.obj},${c},0)`); }
  await s.note('The man with the crate goes to the middle of the deck: not counted', 15);
  await s.walk(m.k, from, 0);
  for (let i = 0; i < 700 && dist(await at(), from) > 0.3; i++) await nap(300);
  await nap(3000);
  await s.note('NOW he walks toward the bow. Watch his LEGS: three messages follow', 40);
  await s.walk(m.k, to, 0); await nap(6000);
  for (let n = 1; n <= 3; n++) {
    console.log('look', n, await call(0));
    await s.note(`RUN message ${n}`, 5); console.log('send', n, await call(1)); await nap(6000);
  }
  await nap(15000);
} finally {
  for (let c = 0; c < 4; c++) await s.hook(`return S.d.crew(${s.ids.obj},${c},1)`);
  console.log('catapult crews on again');
}
process.exit(0);
