// node barfollow.mjs: a tow bar that follows its man: it is where he is plus a fixed distance, so it never moves before him. First one man pushes it, then one pulls it. Aft of amidships.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
import { rig } from './features/machines.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
const a = -50, b = -30, r = 4;
const gone = () => s.mission('local o=StaticObject.getByName("SHOW-fbar-load") if o then o:destroy() end local g=Group.getByName("SHOW-fbar") if g then g:destroy() end return net.lua2json({})');
const arrive = async (m, f) => { for (let n = 0; n < 160; n++) { const q = (await s.men())[m.k]; if (Math.hypot(q.f - f, q.r - r) < 0.4) return; await nap(500); } };
try {
  await gone(); await nap(1500);
  const bar = await rig(s, 'fbar', { type: 'CAM_TOW_Bar01', shape: 'CAM_TOW_Bar01', category: 'ADEquipment' }, [a, r + 6], { base: 'Soldier M4' });
  const m = (await s.men()).filter(x => /^(yellow|brown)/.test(x.name)).sort((x, y) => Math.hypot(x.f - a, x.r - r) - Math.hypot(y.f - a, y.r - r))[0];
  console.log('man', m.name);
  // [words, metres from the man to the middle of the bar, ahead of him +]
  for (const [words, df] of [['he PUSHES it: bar ahead of him', 2.2], ['he PULLS it: bar behind him', -2.2]]) {
    await s.hook('S.movers.fbar=nil return "held"');
    await s.note(`TOW BAR, ${words}. He walks to it first.`, 20); await s.walk(m.k, [a, r], 0); await arrive(m, a);
    await s.hook(`S.over("fbar",{id=${bar.id},man=${m.k},ship=${s.ids.obj},lower=${bar.lower},df=${df},smooth=true}) return "follows"`);
    await nap(6000);
    await s.note('ROLLING: does it look as if HE moves it?', 20); await s.walk(m.k, [b, r], 0); await arrive(m, b); await nap(8000);
  }
} finally {
  await s.hook('S.movers.fbar=nil return "ok"'); await gone(); await s.note('Tow bar removed', 8);
}
process.exit(0);
