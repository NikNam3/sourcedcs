// node runlook.mjs: a crewman walks a long straight leg along the deck; on the way the players' DCS is told to play the move animation at running speed, three times.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
import { rig } from './features/machines.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
console.log(await s.hook('S.f6=S.f6 or package.loadlib(lfs.writedir()..[[Scripts\\SourceGround\\showrun3.dll]],"luaopen_trial")() return tostring(S.f6 ~= nil)'));
const from = [-20, 0], to = [30, 0], dist = (a, b) => Math.hypot(a.f - b[0], a.r - b[1]);
const men = await s.men(), pool = men.filter(m => m.name.startsWith('yellow'));
const m = pool.sort((x, y) => dist(x, from) - dist(y, from))[0];
const at = async () => (await s.men())[m.k];
let long = 1;
const call = go => s.hook(`return S.f6.runlook(${s.ids.obj},${m.k},3.81,${go},${long})`);
try {
  for (let c = 0; c < 4; c++) { await s.hook(`return S.d.assign(${s.ids.obj},${c},0,1)`); await s.hook(`return S.d.crew(${s.ids.obj},${c},0)`); }
  await s.note('The man with the crate goes to the middle of the deck: not counted', 15);
  await s.walk(m.k, from, 0);
  for (let i = 0; i < 700 && dist(await at(), from) > 0.3; i++) await nap(300);
  await nap(3000);
  const speed = v => s.hook(`return S.f6.runspeed(${v}) .. " | " .. S.d.pace(${s.ids.obj},${m.k},${v > 2 ? v : 0})`);
  console.log('read', await s.hook('return S.f6.runspeed(0)'));
  for (const [word, target, deg, every, seconds] of [['A: messages very close, 1 second each', to, 0, 450, 1], ['D: very close, 2 seconds each', from, 180, 450, 2], ['E: like B but 1.5 seconds each', to, 0, 650, 1.5]]) {
    long = seconds;
    await s.note(word, 20); await nap(3000);
    console.log('speed up', await speed(3.81));
    await s.walk(m.k, target, deg); await nap(500);
    const t0 = Date.now(); let last = await at(), t = Date.now(), n = 0, sent = 0;
    while (Date.now() - t0 < 30000 && dist(await at(), target) > 3) { const r = await call(1); n++; if (r.includes('sent')) sent++; await nap(every); }
    const now = await at();
    console.log(word, '| messages', sent, 'of', n, '| speed', (Math.hypot(now.f - last.f, now.r - last.r) / ((Date.now() - t) / 1000)).toFixed(2), 'm/s');
    for (let i = 0; i < 100 && dist(await at(), target) > 0.3; i++) await nap(300);
    console.log('speed back', await speed(1.762));
    await nap(4000);
  }
} finally {
  console.log('restore', await s.hook(`return S.f6.runspeed(1.762) .. " | " .. S.d.pace(${s.ids.obj},${m.k},0)`)); console.log('check', await s.hook('return S.f6.runspeed(0)'));
  for (let c = 0; c < 4; c++) await s.hook(`return S.d.crew(${s.ids.obj},${c},1)`);
  console.log('catapult crews on again');
}
process.exit(0);
