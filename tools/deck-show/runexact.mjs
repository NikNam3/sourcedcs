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
  for (const [word, target, deg, every] of [['1: every 0.62 s', to, 0, 0.62], ['2: every 0.64 s', from, 180, 0.64], ['3: every 0.66 s', to, 0, 0.66], ['4: every 0.68 s', from, 180, 0.68]]) {
    await s.note(`RUN ${word}`, 15); await nap(3000);
    console.log('speed up', await speed(3.81));
    await s.walk(m.k, target, deg); await nap(500);
    await s.hook(`S.run={every=${every},send=function() S.f6.runlook(${s.ids.obj},${m.k},3.81,1,2) end} return "running"`);
    for (let i = 0; i < 200 && dist(await at(), target) > 3; i++) await nap(100);
    await s.hook('S.run=nil return "stopped"');
    for (let i = 0; i < 100 && dist(await at(), target) > 0.3; i++) await nap(300);
    console.log(word, '| speed back', await speed(1.762), '|', await s.hook('return "err "..tostring(S.err)'));
    await nap(3000);
  }
} finally {
  await s.hook('S.run=nil return "stopped"');
  console.log('restore', await s.hook(`return S.f6.runspeed(1.762) .. " | " .. S.d.pace(${s.ids.obj},${m.k},0)`)); console.log('check', await s.hook('return S.f6.runspeed(0)'));
  for (let c = 0; c < 4; c++) await s.hook(`return S.d.crew(${s.ids.obj},${c},1)`);
  console.log('catapult crews on again');
}
process.exit(0);
