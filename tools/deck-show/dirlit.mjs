// node dirlit.mjs: catapult 2 (crew at home) gets the parked F-14 and permission for 60 s: is its director lit? Then the tow bar, driven at its man's own walking speed, starting once he moves.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
import { rig } from './features/machines.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
const ship = s.ids.obj;
const jet = await s.mission('local w=Unit.getByName("CRCDECK-CVN72-310") return net.lua2json({id=w and w.id_})');
const gone = () => s.mission('local o=StaticObject.getByName("SHOW-cbar-load") if o then o:destroy() end local g=Group.getByName("SHOW-cbar") if g then g:destroy() end return net.lua2json({})');
try {
  await s.note('WANDS: catapult 2 (bow, middle) has a jet now. Is its DIRECTOR holding lit wands?', 60);
  console.log(await s.hook(`return S.d.assign(${ship},2,${jet.id},1)`)); console.log(await s.hook(`return S.d.crew(${ship},2,1)`));
  await nap(60000);
} finally { console.log(await s.hook(`return S.d.assign(${ship},2,0,1)`)); }
const a = -50, b = -30, r = 4;
const near = async (m, f, q = r) => { for (let n = 0; n < 160; n++) { const p = (await s.men())[m.k]; if (Math.hypot(p.f - f, p.r - q) < 0.4) return; await nap(500); } };
try {
  await gone(); await nap(1500);
  const bar = await rig(s, 'cbar', { type: 'CAM_TOW_Bar01', shape: 'CAM_TOW_Bar01', category: 'ADEquipment' }, [a, r + 6], { base: 'Soldier M4' });
  const m = (await s.men()).filter(x => /^(yellow|brown)/.test(x.name)).sort((x, y) => Math.hypot(x.f - a, x.r - r) - Math.hypot(y.f - a, y.r - r))[0];
  let speed = 1.6;
  for (const [words, df] of [['he PUSHES it', 2.2], ['he PULLS it', -2.2]]) {
    await s.walk(m.k, [a, r], 0); await near(m, a);
    await s.drive('cbar', bar, [[a + df, r], [a + df, r]], { speed: 0 });
    await s.note(`TOW BAR, ${words}: rolls when he does. Smooth now? Does he keep his distance?`, 30); await nap(6000);
    await s.walk(m.k, [b, r], 0);
    let p0; for (let n = 0; n < 60; n++) { p0 = (await s.men())[m.k]; if (p0.f - a > 0.15) break; await nap(100); }
    const t0 = Date.now();
    await s.drive('cbar', bar, [[a + df, r], [b + df, r]], { speed });
    await nap(6000); const p1 = (await s.men())[m.k]; const v = (p1.f - p0.f) / ((Date.now() - t0) / 1000);
    console.log('walking speed', v.toFixed(2), 'bar was driven at', speed); if (v > 1 && v < 2.2) speed = +v.toFixed(2);
    await near(m, b); await nap(8000);
  }
} finally {
  await s.hook('S.movers.cbar=nil return "ok"'); await gone(); await s.note('Tow bar removed', 8);
}
process.exit(0);
