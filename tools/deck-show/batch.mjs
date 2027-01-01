// node batch.mjs: four things side by side along mid-deck, aft to bow: forklift, walking crew, standing figures, tractor with wing walkers.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
import { rig } from './features/machines.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
const COLOURS = ['yellow', 'green', 'brown', 'blue', 'purple', 'red', 'white'];
for (const [i, c] of COLOURS.entries()) await s.object(`jacket-${c}`, [20, -8 + i * 1.8], { type: 'us carrier tech', shape: 'carrier_tech_USA', category: 'Personnel', livery: c, deg: 180 });
const lap = [[-22, -6], [-10, -6], [-10, 4], [-22, 4], [-22, -6]];
const fork = await rig(s, 'fork', { type: 'CV_59_H60', category: 'ADEquipment' }, lap[0], { base: 'Soldier M4' });
const tractor = await rig(s, 'tr', { type: 'AS32-31A', category: 'ADEquipment' }, [32, -2], { base: 'Soldier M4' });
const men = await s.men(), taken = new Set();
const nearest = (f, r, colour) => { const m = men.filter(x => !taken.has(x.k) && (!colour || x.name.startsWith(colour))).sort((a, b) => Math.hypot(a.f - f, a.r - r) - Math.hypot(b.f - f, b.r - r))[0]; taken.add(m.k); return m; };
const walkers = ['yellow', 'white', 'green', 'brown'].map((c, i) => nearest(5, -6 + i * 3, c));
const wings = [nearest(32, -6), nearest(32, 2)];
try {
  for (let c = 0; c < 4; c++) { await s.hook(`return S.d.assign(${s.ids.obj},${c},0,1)`); await s.hook(`return S.d.crew(${s.ids.obj},${c},0)`); }
  await s.note('Aft to bow: 1 forklift, 2 walking crew, 3 standing figures, 4 tractor with wing walkers (they start in about a minute)', 60);
  for (const [i, m] of walkers.entries()) await s.walk(m.k, [5, -6 + i * 3], 180);
  for (const [i, m] of wings.entries()) await s.walk(m.k, [32, i ? 1 : -5], 0);
  await s.drive('fork', fork, [...lap, ...lap.slice(1), ...lap.slice(1), ...lap.slice(1)], { speed: 1.5 });
  await nap(60000);
  await s.note('4: the tractor drives toward the bow, a man on each side', 20);
  await s.drive('tr', tractor, [[32, -2], [52, -2]], { speed: 1.6 });
  await nap(1000);
  for (const [i, m] of wings.entries()) await s.walk(m.k, [52, i ? 1 : -5], 0);
  await nap(40000);
  console.log('walkers', walkers.map(m => m.name).join(' '), '| wings', wings.map(m => m.name).join(' '));
  console.log(await s.hook('return "err "..tostring(S.err)'));
} finally {
  for (let c = 0; c < 4; c++) await s.hook(`return S.d.crew(${s.ids.obj},${c},1)`);
}
process.exit(0);
