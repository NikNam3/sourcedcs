// node jobs.mjs: two yellow/brown shirts (no catapult crew) to the parked F-14: one kneels at the port main wheel (C02), one at the starboard side of the nose (H01). Catapult crews are not touched.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
const men = await s.men(), pool = men.filter(m => /^(yellow|brown)/.test(m.name));
const taken = new Set(), pick = ([f, r]) => { const m = pool.filter(x => !taken.has(x.k)).sort((a, b) => Math.hypot(a.f - f, a.r - r) - Math.hypot(b.f - f, b.r - r))[0]; taken.add(m.k); return m; };
const jobs = [[[-14.6, 34.8], 0], [[-9, 30.4], 180]].map(([to, face]) => ({ to, face, m: pick(to) }));
for (const j of jobs) console.log(j.m.name, 'to', j.to.join(' '));
await s.note('Two shirts walk to the parked F-14: one to a main wheel, one beside the nose. Then both kneel.', 30);
for (const j of jobs) await s.walk(j.m.k, j.to, j.face);
for (let i = 0; i < 200; i++) { const all = await s.men(); if (jobs.every(j => Math.hypot(all[j.m.k].f - j.to[0], all[j.m.k].r - j.to[1]) < 0.5)) break; await nap(500); }
await nap(3000);
await s.hook('S.f3=S.f3 or package.loadlib(lfs.writedir()..[[Scripts\\\\SourceGround\\\\showsign.dll]],"luaopen_trial")() return "ok"');
await s.note('KNEELING now, for 30 seconds: at wheel and nose. Do they stay down? Good enough for chains and fuelling?', 35);
for (const j of jobs) console.log(await s.hook(`return S.f3.sign(${s.ids.obj},${j.m.k},6,1,0,30,1)`));
const end = await s.men(); for (const j of jobs) console.log(j.m.name, 'is at', end[j.m.k].f, end[j.m.k].r);
await nap(36000);
process.exit(0);
