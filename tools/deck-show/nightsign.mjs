// node nightsign.mjs: one of our walking shirts, under a white box, gives signals at night. Are his wands lit while he does?
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
import { rig } from './features/machines.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
const to = [-40, 4];
const m = (await s.men()).filter(x => /^yellow/.test(x.name)).sort((x, y) => Math.hypot(x.f - to[0], x.r - to[1]) - Math.hypot(y.f - to[0], y.r - to[1]))[0];
const gone = () => s.mission('local o=StaticObject.getByName("SHOW-nover-load") if o then o:destroy() end local g=Group.getByName("SHOW-nover") if g then g:destroy() end return net.lua2json({})');
try {
  const box = await rig(s, 'nover', { type: 'Cargo06', shape: 'M92_Cargo06', category: 'Fortifications' }, [m.f, m.r], { base: 'Soldier M4' });
  await s.hook(`S.over("nover",{id=${box.id},man=${m.k},ship=${s.ids.obj},lower=${(box.lower - 3).toFixed(2)}}) return "marked"`);
  await s.note('The yellow shirt under the WHITE BOX (aft of amidships) walks a step, then gives signals', 20);
  await s.walk(m.k, to, 0);
  for (let n = 0; n < 160; n++) { const q = (await s.men())[m.k]; if (Math.hypot(q.f - to[0], q.r - to[1]) < 0.4) break; await nap(500); }
  await nap(3000);
  await s.hook('S.f3=S.f3 or package.loadlib(lfs.writedir()..[[Scripts\\\\SourceGround\\\\showsign.dll]],"luaopen_trial")() return "ok"');
  for (const [word, g] of [['COME AHEAD', 0], ['STOP / brakes', 3], ['TURN LEFT', 1]]) {
    await s.note(`He signals ${word}: are his wands LIT?`, 20); console.log(word, await s.hook(`return S.f3.sign(${s.ids.obj},${m.k},${g},1,0,15,1)`)); await nap(22000);
  }
} finally {
  await s.hook('S.movers.nover=nil return "ok"'); await gone(); await s.note('Box removed', 5);
}
process.exit(0);
