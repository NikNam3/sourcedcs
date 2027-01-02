// node onebar.mjs: as carriers do it: one man walks ahead, the tow bar in line behind him, tractor end toward him, 1.75 m from its middle (ring end 1.62 from the middle, measured, plus his hands). Twice there and back to the start.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
import { rig } from './features/machines.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
const a = -50, b = -30, r = 4, D = 1.75, V = 1.68;
const gone = () => s.mission('local o=StaticObject.getByName("SHOW-obar-load") if o then o:destroy() end local g=Group.getByName("SHOW-obar") if g then g:destroy() end return net.lua2json({})');
try {
  await gone(); await nap(1500);
  const bar = await rig(s, 'obar', { type: 'CAM_TOW_Bar01', shape: 'CAM_TOW_Bar01', category: 'ADEquipment' }, [a - D, r + 6], { base: 'Soldier M4', deg: 180 });
  const m = (await s.men()).filter(x => /^(yellow|brown)/.test(x.name)).sort((x, y) => Math.hypot(x.f - a, x.r - r) - Math.hypot(y.f - a, y.r - r))[0];
  const box = await rig(s, 'obox', { type: 'Cargo06', shape: 'M92_Cargo06', category: 'Fortifications' }, [m.f, m.r], { base: 'Soldier M4' });
  await s.hook(`S.over("obox",{id=${box.id},man=${m.k},ship=${s.ids.obj},lower=${(box.lower - 3).toFixed(2)}}) return "marked"`);
  const near = async f => { for (let n = 0; n < 160; n++) { const p = (await s.men())[m.k]; if (Math.hypot(p.f - f, p.r - r) < 0.4) return; await nap(500); } };
  for (const n of [1, 2]) {
    await s.walk(m.k, [a - 1, r + 2], 0); await nap(4000); await s.walk(m.k, [a, r], 0); await near(a);
    await s.drive('obar', bar, [[a - D, r], [a - D, r]], { speed: 0, back: false });
    await s.note(`TOW BAR ${n} of 2: one man ahead, bar behind him. Behind amidships.`, 20); await nap(6000);
    await s.walk(m.k, [b, r], 0);
    for (let i = 0; i < 60; i++) { if ((await s.men())[m.k].f - a > 0.15) break; await nap(100); }
    await s.drive('obar', bar, [[a - D, r], [b - D, r]], { speed: V, back: false });
    await near(b); await nap(9000);
  }
} finally {
  await s.hook('S.movers.obar=nil S.movers.obox=nil return "ok"'); await gone(); await s.mission('local o=StaticObject.getByName("SHOW-obox-load") if o then o:destroy() end local g=Group.getByName("SHOW-obox") if g then g:destroy() end return net.lua2json({})'); await s.note('Tow bar removed', 8);
}
process.exit(0);
