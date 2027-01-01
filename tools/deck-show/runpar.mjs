// node runpar.mjs: four crewmen run side by side along mid-deck, each sent the run movement at another interval; there and back twice.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const EVERY = [0.60, 0.61, 0.62, 0.63], LANE = [-4.5, -1.5, 1.5, 4.5], FROM = -20, TO = 30;
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
await s.hook('S.runs={} S.f6=S.f6 or package.loadlib(lfs.writedir()..[[Scripts\\SourceGround\\showrun3.dll]],"luaopen_trial")() return tostring(S.f6 ~= nil)');
const pool = (await s.men()).filter(m => m.name.startsWith('yellow'));
const men = LANE.map(r => { pool.sort((a, b) => Math.hypot(a.f - FROM, a.r - r) - Math.hypot(b.f - FROM, b.r - r)); return pool.shift(); });
const there = async f => { for (let i = 0; i < 700; i++) { const all = await s.men(); if (men.every((m, k) => Math.hypot(all[m.k].f - f, all[m.k].r - LANE[k]) < 0.4)) break; await nap(300); } await nap(2000); };
const speed = v => s.hook(`return S.f6.runspeed(${v}) .. " | " .. S.d.pace(${s.ids.obj},${men[0].k},${v > 2 ? v : 0})`);
const stop = () => s.hook('S.runs={} return "stopped"');
try {
  console.log('restore', await speed(1.762));
  for (let c = 0; c < 4; c++) { await s.hook(`return S.d.assign(${s.ids.obj},${c},0,1)`); await s.hook(`return S.d.crew(${s.ids.obj},${c},0)`); }
  await s.note('Four yellow shirts line up at mid-deck: not counted yet', 15);
  for (const [k, m] of men.entries()) await s.walk(m.k, [FROM, LANE[k]], 0);
  await there(FROM);
  for (const [round, [f, deg]] of [[TO, 0], [FROM, 180], [TO, 0], [FROM, 180]].entries()) {
    await s.note(`RUNNING, round ${round + 1} of 4. Port to starboard: 1 = 0.60 s, 2 = 0.61, 3 = 0.62, 4 = 0.63`, 14); await nap(3000);
    console.log('speed', await speed(3.81));
    for (const [k, m] of men.entries()) await s.walk(m.k, [f, LANE[k]], deg);
    await nap(500);
    // which lane is which stays the same on the way back
    for (const [k, m] of men.entries()) await s.hook(`S.runs[${k + 1}]={every=${EVERY[k]},send=function() S.f6.runlook(${s.ids.obj},${m.k},3.81,1,2) end} return "running"`);
    for (let i = 0; i < 200; i++) { const p = (await s.men())[men[0].k]; if (Math.abs(p.f - f) <= 3) break; await nap(100); }
    await stop(); await there(f);
    console.log('round', round + 1, '| speed back', await speed(1.762), '|', await s.hook('return "err "..tostring(S.err)'));
  }
} finally {
  await stop();
  console.log('restore', await speed(1.762), '| check', await s.hook('return S.f6.runspeed(0)'));
  for (let c = 0; c < 4; c++) await s.hook(`return S.d.crew(${s.ids.obj},${c},1)`);
}
process.exit(0);
