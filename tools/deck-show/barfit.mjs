// node barfit.mjs D [remove]: a man stands still with the tow bar's middle D m behind him, ring end toward him. Run again with another D; `remove` takes the bar away.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
import { rig } from './features/machines.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
const a = -40, r = 4, D = Number(process.argv[2]);
await s.hook('S.movers.obar=nil S.movers.obox=nil return "ok"');
for (const n of ['obar', 'obox']) await s.mission(`local o=StaticObject.getByName("SHOW-${n}-load") if o then o:destroy() end local g=Group.getByName("SHOW-${n}") if g then g:destroy() end return net.lua2json({})`);
if (process.argv[2] !== 'remove') {
  await nap(1500);
  const m = (await s.men()).filter(x => /^(yellow|brown)/.test(x.name)).sort((x, y) => Math.hypot(x.f - a, x.r - r) - Math.hypot(y.f - a, y.r - r))[0];
  if (Math.hypot(m.f - a, m.r - r) > 0.4) { await s.walk(m.k, [a - 2, r], 0); await nap(4000); await s.walk(m.k, [a, r], 0); for (let i = 0; i < 60; i++) { const p = (await s.men())[m.k]; if (Math.hypot(p.f - a, p.r - r) < 0.4) break; await nap(500); } }
  const p = (await s.men())[m.k];
  const bar = await rig(s, 'obar', { type: 'CAM_TOW_Bar01', shape: 'CAM_TOW_Bar01', category: 'ADEquipment' }, [p.f - D, p.r + 6], { base: 'Soldier M4', deg: 180 });
  await s.drive('obar', bar, [[p.f - D, p.r], [p.f - D, p.r]], { speed: 0, back: false });
  console.log(m.name, p.f.toFixed(2), p.r.toFixed(2), 'D', D);
  await s.note(`Man stands aft of amidships, bar ${D} m behind. Closer, further, or right?`, 30);
}
process.exit(0);
